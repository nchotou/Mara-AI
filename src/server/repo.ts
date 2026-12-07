import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { UNTITLED } from '../shared/title.ts';
import type { Conversation, ConversationStatus, Message, PersonaId, Role } from '../shared/types.ts';

export interface ConversationRecord extends Conversation {
  ownerId: string;
}

export interface NewConversation {
  ownerId: string;
  personaId: PersonaId;
  greeting: string;
}

export interface NewMessage {
  conversationId: string;
  role: Role;
  text: string;
  interrupted?: boolean;
}

export interface ConversationPatch {
  title?: string;
  shared?: boolean;
}

export interface ConversationRepo {
  create(input: NewConversation): ConversationRecord;
  findById(id: string): ConversationRecord | null;
  listByOwner(ownerId: string): Conversation[];
  listMessages(conversationId: string): Message[];
  addMessage(input: NewMessage): Message;
  update(id: string, patch: ConversationPatch): void;
  end(id: string): void;
  remove(id: string): void;
  /**
   * Cuts the newest message down to what the caller heard. Returns false,
   * changing nothing, unless that message is the assistant's and `heardText`
   * is a prefix of it.
   */
  truncateLastAssistant(conversationId: string, heardText: string): boolean;
}

export interface RepoOptions {
  now?: () => number;
  newId?: () => string;
}

interface ConversationRow {
  id: string;
  owner_id: string;
  persona_id: string;
  title: string;
  status: string;
  shared: number;
  created_at: number;
  ended_at: number | null;
  message_count: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  text: string;
  created_at: number;
  interrupted: number;
}

const CONVERSATION_COLUMNS = `
  c.id, c.owner_id, c.persona_id, c.title, c.status, c.shared, c.created_at, c.ended_at,
  (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count`;

function toRecord(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    personaId: row.persona_id as PersonaId,
    title: row.title,
    status: row.status as ConversationStatus,
    shared: row.shared === 1,
    createdAt: row.created_at,
    endedAt: row.ended_at,
    messageCount: row.message_count,
  };
}

function toConversation(row: ConversationRow): Conversation {
  const { ownerId: _ownerId, ...conversation } = toRecord(row);
  return conversation;
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as Role,
    text: row.text,
    createdAt: row.created_at,
    interrupted: row.interrupted === 1,
  };
}

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function createConversationRepo(db: DatabaseSync, options: RepoOptions = {}): ConversationRepo {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  const insertMessage = (input: NewMessage): Message => {
    const message: Message = {
      id: newId(),
      conversationId: input.conversationId,
      role: input.role,
      text: input.text,
      createdAt: now(),
      interrupted: input.interrupted ?? false,
    };
    db.prepare(
      'INSERT INTO messages (id, conversation_id, role, text, created_at, interrupted) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(message.id, message.conversationId, message.role, message.text, message.createdAt, message.interrupted ? 1 : 0);
    return message;
  };

  const findById = (id: string): ConversationRecord | null => {
    const row = db.prepare(`SELECT ${CONVERSATION_COLUMNS} FROM conversations c WHERE c.id = ?`).get(id) as
      | ConversationRow
      | undefined;
    return row ? toRecord(row) : null;
  };

  return {
    create({ ownerId, personaId, greeting }) {
      const id = newId();
      db.prepare(
        'INSERT INTO conversations (id, owner_id, persona_id, title, status, shared, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      ).run(id, ownerId, personaId, UNTITLED, 'live', now());
      insertMessage({ conversationId: id, role: 'assistant', text: greeting });
      const created = findById(id);
      if (!created) throw new Error('Conversation was not saved.');
      return created;
    },

    findById,

    listByOwner(ownerId) {
      const rows = db
        .prepare(`SELECT ${CONVERSATION_COLUMNS} FROM conversations c WHERE c.owner_id = ? ORDER BY c.created_at DESC, c.rowid DESC`)
        .all(ownerId) as unknown as ConversationRow[];
      return rows.map(toConversation);
    },

    listMessages(conversationId) {
      const rows = db
        .prepare('SELECT id, conversation_id, role, text, created_at, interrupted FROM messages WHERE conversation_id = ? ORDER BY seq')
        .all(conversationId) as unknown as MessageRow[];
      return rows.map(toMessage);
    },

    addMessage: insertMessage,

    update(id, patch) {
      if (patch.title !== undefined) db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(patch.title, id);
      if (patch.shared !== undefined) {
        db.prepare('UPDATE conversations SET shared = ? WHERE id = ?').run(patch.shared ? 1 : 0, id);
      }
    },

    end(id) {
      db.prepare("UPDATE conversations SET status = 'ended', ended_at = ? WHERE id = ? AND status = 'live'").run(now(), id);
    },

    remove(id) {
      db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    },

    truncateLastAssistant(conversationId, heardText) {
      // Only the newest message can have been cut short. If the caller spoke
      // last, the reply they interrupted was never stored, and an older reply
      // (which they heard in full) must not be touched.
      const last = db
        .prepare('SELECT seq, role, text FROM messages WHERE conversation_id = ? ORDER BY seq DESC LIMIT 1')
        .get(conversationId) as { seq: number; role: string; text: string } | undefined;
      if (!last || last.role !== 'assistant') return false;
      const heard = collapseWhitespace(heardText);
      const original = collapseWhitespace(last.text);
      if (!original.startsWith(heard) || heard === original) return false;
      if (heard === '') {
        db.prepare('DELETE FROM messages WHERE seq = ?').run(last.seq);
        return true;
      }
      db.prepare('UPDATE messages SET text = ?, interrupted = 1 WHERE seq = ?').run(heard, last.seq);
      return true;
    },
  };
}
