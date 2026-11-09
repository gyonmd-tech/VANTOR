import { z } from 'zod';
import { listQuerySchema } from './common';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,63}$/, 'Huruf kecil, angka, titik, garis bawah (3–64 karakter)');

export const passwordSchema = z
  .string()
  .min(10, 'Minimal 10 karakter')
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Harus berisi huruf dan angka');

export const createUserSchema = z.object({
  username: usernameSchema,
  fullName: z.string().trim().min(2, 'Minimal 2 karakter').max(120),
  password: passwordSchema,
  roleIds: z.array(z.uuid()).min(1, 'Pilih minimal satu peran'),
  branchIds: z.array(z.uuid()).default([]),
});
export type CreateUserInput = z.input<typeof createUserSchema>;
export type CreateUserDto = z.output<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  roleIds: z.array(z.uuid()).min(1, 'Pilih minimal satu peran').optional(),
  branchIds: z.array(z.uuid()).optional(),
});
export type UpdateUserInput = z.input<typeof updateUserSchema>;
export type UpdateUserDto = z.output<typeof updateUserSchema>;

export const resetPasswordSchema = z.object({ password: passwordSchema });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changeOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Wajib diisi'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Konfirmasi tidak sama',
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'Password baru harus berbeda',
  });
export type ChangeOwnPasswordInput = z.input<typeof changeOwnPasswordSchema>;

export const userListQuerySchema = listQuerySchema.extend({
  roleId: z.uuid().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type UserListQuery = z.output<typeof userListQuerySchema>;

export type UserDto = {
  id: string;
  username: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  roles: { id: string; code: string; name: string }[];
  branches: { id: string; code: string; name: string }[];
  activeSessions: number;
  createdAt: string;
};

// ─── Roles ───────────────────────────────────────────────────────────────

export const roleCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{1,47}$/, 'Huruf besar & garis bawah, contoh: SALES_MANAGER');

export const createRoleSchema = z.object({
  code: roleCodeSchema,
  name: z.string().trim().min(2).max(120),
  description: z
    .union([z.string().trim().max(300), z.null()])
    .optional()
    .transform((v) => v || null),
  permissions: z.array(z.string().max(96)).default([]),
});
export type CreateRoleInput = z.input<typeof createRoleSchema>;
export type CreateRoleDto = z.output<typeof createRoleSchema>;

export const updateRoleSchema = createRoleSchema.omit({ code: true }).partial();
export type UpdateRoleInput = z.input<typeof updateRoleSchema>;
export type UpdateRoleDto = z.output<typeof updateRoleSchema>;

export type RoleDto = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
};

export type PermissionDto = { key: string; description: string };
