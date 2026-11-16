import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../platform/permissions/permission-registry.js';

/** M9b Asisten AI (ADR-035): every role may ask; settings and the question log are for Admin. */
export const ASSISTANT_PERMISSIONS: PermissionDef[] = [
  { key: P.assistant.use, description: 'Asisten AI: bertanya tentang data yang boleh dilihat' },
  { key: P.assistant.settings, description: 'Asisten AI: mengatur penyedia, model, harga, dan batas' },
  { key: P.assistant.logs, description: 'Asisten AI: melihat & menghapus log pertanyaan' },
];
