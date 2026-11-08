import { z } from 'zod';

export const loginSchema = z.object({
  username: z.string().trim().min(3, 'Minimal 3 karakter').max(64),
  password: z.string().min(8, 'Minimal 8 karakter').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export type MeResponse = {
  id: string;
  username: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  branchIds: string[];
};
