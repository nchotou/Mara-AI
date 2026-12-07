import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AccountProfile, WorkspaceMember, WorkspaceRole } from '../../shared/types.ts';

interface AccountRow {
  id: string;
  owner_id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: WorkspaceRole;
  created_at: number;
}

interface MemberRow {
  id: string;
  owner_id: string;
  email: string;
  role: WorkspaceRole;
  invited_at: number;
}

const KEY_LENGTH = 64;

/** Derives a salted scrypt hash using Node's built-in crypto module. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${salt}:${derived}`;
}

/** Verifies a password against a stored `salt:hash` string in constant time. */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  const salt = parts[0];
  const hashHex = parts[1];
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function toAccountProfile(row: AccountRow): AccountProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    createdAt: row.created_at,
  };
}

function toMember(row: MemberRow): WorkspaceMember {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    invitedAt: row.invited_at,
  };
}

export interface RegisterAccountInput {
  email: string;
  displayName: string;
  password: string;
}

export interface InviteMemberInput {
  email: string;
  role: WorkspaceRole;
}

export interface AuthRepo {
  getAccountByOwner(ownerId: string): AccountProfile | null;
  register(
    ownerId: string,
    input: RegisterAccountInput,
  ): { ok: true; account: AccountProfile } | { ok: false; reason: 'conflict' };
  authenticate(email: string, password: string): { account: AccountProfile; ownerId: string } | null;
  listMembers(ownerId: string): WorkspaceMember[];
  inviteMember(
    ownerId: string,
    input: InviteMemberInput,
  ): { ok: true; member: WorkspaceMember } | { ok: false; reason: 'conflict' };
  updateMemberRole(ownerId: string, memberId: string, role: WorkspaceRole): WorkspaceMember | null;
  removeMember(ownerId: string, memberId: string): boolean;
}

export interface CreateAuthRepoOptions {
  now?: () => number;
  newId?: () => string;
}

export function createAuthRepo(db: DatabaseSync, options: CreateAuthRepoOptions = {}): AuthRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const findAccountByOwnerStmt = db.prepare(
    'SELECT id, owner_id, email, display_name, password_hash, role, created_at FROM accounts WHERE owner_id = ?',
  );
  const findAccountByEmailStmt = db.prepare(
    'SELECT id, owner_id, email, display_name, password_hash, role, created_at FROM accounts WHERE email = ?',
  );
  const insertAccountStmt = db.prepare(
    `INSERT INTO accounts (id, owner_id, email, display_name, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  const listMembersStmt = db.prepare(
    'SELECT id, owner_id, email, role, invited_at FROM workspace_members WHERE owner_id = ? ORDER BY invited_at DESC',
  );
  const findMemberStmt = db.prepare(
    'SELECT id, owner_id, email, role, invited_at FROM workspace_members WHERE id = ? AND owner_id = ?',
  );
  const findMemberByEmailStmt = db.prepare(
    'SELECT id, owner_id, email, role, invited_at FROM workspace_members WHERE owner_id = ? AND email = ?',
  );
  const insertMemberStmt = db.prepare(
    'INSERT INTO workspace_members (id, owner_id, email, role, invited_at) VALUES (?, ?, ?, ?, ?)',
  );
  const updateMemberRoleStmt = db.prepare('UPDATE workspace_members SET role = ? WHERE id = ? AND owner_id = ?');
  const deleteMemberStmt = db.prepare('DELETE FROM workspace_members WHERE id = ? AND owner_id = ?');

  return {
    getAccountByOwner(ownerId) {
      const row = findAccountByOwnerStmt.get(ownerId) as AccountRow | undefined;
      return row ? toAccountProfile(row) : null;
    },

    register(ownerId, input) {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (findAccountByOwnerStmt.get(ownerId) || findAccountByEmailStmt.get(normalizedEmail)) {
        return { ok: false, reason: 'conflict' };
      }
      const id = newId();
      const createdAt = now();
      const passwordHash = hashPassword(input.password);
      insertAccountStmt.run(id, ownerId, normalizedEmail, input.displayName.trim(), passwordHash, 'owner', createdAt);
      return {
        ok: true,
        account: {
          id,
          email: normalizedEmail,
          displayName: input.displayName.trim(),
          role: 'owner',
          createdAt,
        },
      };
    },

    authenticate(email, password) {
      const normalizedEmail = email.trim().toLowerCase();
      const row = findAccountByEmailStmt.get(normalizedEmail) as AccountRow | undefined;
      if (!row || !verifyPassword(password, row.password_hash)) return null;
      return {
        account: toAccountProfile(row),
        ownerId: row.owner_id,
      };
    },

    listMembers(ownerId) {
      return (listMembersStmt.all(ownerId) as unknown as MemberRow[]).map(toMember);
    },

    inviteMember(ownerId, input) {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (findMemberByEmailStmt.get(ownerId, normalizedEmail)) {
        return { ok: false, reason: 'conflict' };
      }
      const id = newId();
      const invitedAt = now();
      insertMemberStmt.run(id, ownerId, normalizedEmail, input.role, invitedAt);
      return {
        ok: true,
        member: {
          id,
          email: normalizedEmail,
          role: input.role,
          invitedAt,
        },
      };
    },

    updateMemberRole(ownerId, memberId, role) {
      const result = updateMemberRoleStmt.run(role, memberId, ownerId);
      if (result.changes === 0) return null;
      const row = findMemberStmt.get(memberId, ownerId) as MemberRow | undefined;
      return row ? toMember(row) : null;
    },

    removeMember(ownerId, memberId) {
      return deleteMemberStmt.run(memberId, ownerId).changes > 0;
    },
  };
}
