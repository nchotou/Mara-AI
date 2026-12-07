import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { UNTITLED } from '../shared/title.ts';
import { IN_MEMORY, openDatabase } from './db.ts';
import { collapseWhitespace, createConversationRepo } from './repo.ts';
import type { ConversationRepo } from './repo.ts';

interface Fixture {
  repo: ConversationRepo;
  advance(ms: number): void;
}

function createFixture(): Fixture {
  let time = 1_000;
  let nextId = 0;
  const repo = createConversationRepo(openDatabase(IN_MEMORY), {
    now: () => time,
    newId: () => `id-${(nextId += 1)}`,
  });
  return {
    repo,
    advance: (ms) => {
      time += ms;
    },
  };
}

const start = (repo: ConversationRepo, ownerId: string = 'owner-a') =>
  repo.create({ ownerId, personaId: 'mara', greeting: 'Hello there. How are you today?' });

describe('conversation repo', () => {
  test('creates a live, private, untitled conversation that opens with the greeting', () => {
    const { repo } = createFixture();

    const created = start(repo);

    expect(created).toMatchObject({ ownerId: 'owner-a', personaId: 'mara', title: UNTITLED, status: 'live', shared: false });
    expect(created.endedAt).toBeNull();
    expect(created.messageCount).toBe(1);
    expect(repo.listMessages(created.id)).toMatchObject([{ role: 'assistant', text: 'Hello there. How are you today?', interrupted: false }]);
  });

  test('returns null for an id that does not exist', () => {
    const { repo } = createFixture();

    expect(repo.findById('missing')).toBeNull();
  });

  test('lists only the owner’s conversations, newest first, without the owner id', () => {
    const { repo, advance } = createFixture();
    const first = start(repo);
    advance(10);
    const second = start(repo);
    start(repo, 'owner-b');

    const listed = repo.listByOwner('owner-a');

    expect(listed.map((conversation) => conversation.id)).toEqual([second.id, first.id]);
    expect(listed[0]).not.toHaveProperty('ownerId');
  });

  test('keeps messages in the order they were added', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    repo.addMessage({ conversationId: id, role: 'user', text: 'First' });
    repo.addMessage({ conversationId: id, role: 'assistant', text: 'Second', interrupted: true });

    expect(repo.listMessages(id).map((message) => [message.text, message.interrupted])).toEqual([
      ['Hello there. How are you today?', false],
      ['First', false],
      ['Second', true],
    ]);
    expect(repo.findById(id)?.messageCount).toBe(3);
  });

  test('updates the title and the shared flag independently', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    repo.update(id, { title: 'Trip planning' });
    repo.update(id, { shared: true });

    expect(repo.findById(id)).toMatchObject({ title: 'Trip planning', shared: true });
  });

  test('ends a conversation once and keeps the first end time', () => {
    const { repo, advance } = createFixture();
    const { id } = start(repo);
    advance(500);

    repo.end(id);
    advance(500);
    repo.end(id);

    expect(repo.findById(id)).toMatchObject({ status: 'ended', endedAt: 1_500 });
  });

  test('removing a conversation removes its messages too', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    repo.remove(id);

    expect(repo.findById(id)).toBeNull();
    expect(repo.listMessages(id)).toEqual([]);
  });
});

describe('truncating the last reply to what the caller heard', () => {
  test('cuts the reply to the heard prefix and marks it interrupted', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    const changed = repo.truncateLastAssistant(id, 'Hello  there.');

    expect(changed).toBe(true);
    expect(repo.listMessages(id)).toMatchObject([{ text: 'Hello there.', interrupted: true }]);
  });

  test('refuses text that the reply never contained', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    const changed = repo.truncateLastAssistant(id, 'I confess to everything');

    expect(changed).toBe(false);
    expect(repo.listMessages(id)).toMatchObject([{ text: 'Hello there. How are you today?', interrupted: false }]);
  });

  test('leaves a fully heard reply untouched', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    expect(repo.truncateLastAssistant(id, 'Hello there. How are you today?')).toBe(false);
    expect(repo.listMessages(id)[0]?.interrupted).toBe(false);
  });

  test('drops the reply when nothing was heard, then has nothing left to cut', () => {
    const { repo } = createFixture();
    const { id } = start(repo);

    expect(repo.truncateLastAssistant(id, '   ')).toBe(true);
    expect(repo.listMessages(id)).toEqual([]);
    expect(repo.truncateLastAssistant(id, '')).toBe(false);
  });

  test('leaves an earlier reply alone when the caller spoke last', () => {
    const { repo } = createFixture();
    const { id } = start(repo);
    repo.addMessage({ conversationId: id, role: 'user', text: 'Fine' });

    const changed = repo.truncateLastAssistant(id, '');

    expect(changed).toBe(false);
    expect(repo.listMessages(id)).toHaveLength(2);
  });

  test('only touches the most recent reply', () => {
    const { repo } = createFixture();
    const { id } = start(repo);
    repo.addMessage({ conversationId: id, role: 'user', text: 'Fine' });
    repo.addMessage({ conversationId: id, role: 'assistant', text: 'Glad to hear it. What happened?' });

    repo.truncateLastAssistant(id, 'Glad to hear it.');

    expect(repo.listMessages(id).map((message) => message.text)).toEqual(['Hello there. How are you today?', 'Fine', 'Glad to hear it.']);
  });
});

describe('database', () => {
  test('creates the folder and file for a path that does not exist yet', () => {
    const folder = mkdtempSync(join(tmpdir(), 'tandem-db-'));
    const path = join(folder, 'nested', 'tandem.db');

    const db = openDatabase(path);
    const repo = createConversationRepo(db);
    const created = start(repo);
    db.close();

    expect(existsSync(path)).toBe(true);
    expect(created.status).toBe('live');
    rmSync(folder, { recursive: true, force: true });
  });

  test('collapses runs of whitespace', () => {
    expect(collapseWhitespace('  a \n b\t c ')).toBe('a b c');
  });
});
