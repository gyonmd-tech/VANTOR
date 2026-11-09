import { describe, expect, it } from 'vitest';
import {
  assertKnownPermissions,
  assertRoleDeletable,
  assertRoleEditable,
  assertSelfEditAllowed,
  mustRevokeSessions,
} from './user-rules.js';

const ADMIN = 'role-admin';
const me = { id: 'u1', isActive: true, roleIds: [ADMIN, 'role-x'] };

describe('assertSelfEditAllowed (CORE-R09)', () => {
  it('blocks self-deactivation', () => {
    expect(() => assertSelfEditAllowed('u1', me, { isActive: false }, ADMIN)).toThrow(/menonaktifkan/);
  });
  it('blocks removing own ADMIN role', () => {
    expect(() => assertSelfEditAllowed('u1', me, { roleIds: ['role-x'] }, ADMIN)).toThrow(/ADMIN/);
  });
  it('allows editing other users, and harmless self edits', () => {
    expect(() => assertSelfEditAllowed('u2', me, { isActive: false, roleIds: [] }, ADMIN)).not.toThrow();
    expect(() => assertSelfEditAllowed('u1', me, { roleIds: [ADMIN] }, ADMIN)).not.toThrow();
  });
});

describe('mustRevokeSessions (CORE-R10)', () => {
  it('revokes on deactivation or role removal only', () => {
    expect(mustRevokeSessions(me, { isActive: false })).toBe(true);
    expect(mustRevokeSessions(me, { roleIds: [ADMIN] })).toBe(true);
    expect(mustRevokeSessions(me, { roleIds: [ADMIN, 'role-x', 'role-y'] })).toBe(false);
    expect(mustRevokeSessions({ ...me, isActive: false }, { isActive: false })).toBe(false);
  });
});

describe('role rules (CORE-R11)', () => {
  it('system roles are read-only', () => {
    expect(() => assertRoleEditable({ isSystem: true, code: 'ADMIN' })).toThrow(/sistem/);
    expect(() => assertRoleEditable({ isSystem: false, code: 'X' })).not.toThrow();
  });
  it('roles in use cannot be deleted', () => {
    expect(() => assertRoleDeletable({ isSystem: false, code: 'X' }, { users: 2, rules: 0 })).toThrow(/2 pengguna/);
    expect(() => assertRoleDeletable({ isSystem: false, code: 'X' }, { users: 0, rules: 1 })).toThrow(/aturan/);
    expect(() => assertRoleDeletable({ isSystem: false, code: 'X' }, { users: 0, rules: 0 })).not.toThrow();
  });
});

describe('assertKnownPermissions', () => {
  const known = new Set(['core.a.view', 'core.a.manage']);
  it('dedupes and sorts known keys', () => {
    expect(assertKnownPermissions(['core.a.manage', 'core.a.view', 'core.a.view'], known)).toEqual([
      'core.a.manage',
      'core.a.view',
    ]);
  });
  it('rejects unknown keys', () => {
    expect(() => assertKnownPermissions(['core.zzz.view'], known)).toThrow(/core.zzz.view/);
  });
});
