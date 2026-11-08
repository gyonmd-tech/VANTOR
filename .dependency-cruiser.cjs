/**
 * Module boundary rules (ADR-001, docs/foundation/05 §4). Run: pnpm boundaries
 * Paths are relative to apps/api/src.
 */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-cross-module-internals',
      comment:
        'A module may use another module only through its public/ folder (facade, events, permissions).',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+/[^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+/[^/]+)/',
        pathNot: ['^apps/api/src/modules/$1/', '^apps/api/src/modules/[^/]+/[^/]+/public/'],
      },
    },
    {
      name: 'domain-is-pure',
      comment: 'domain/ holds pure business rules: no Nest, Prisma, platform or infrastructure imports.',
      severity: 'error',
      from: { path: '/domain/' },
      to: {
        path: ['@nestjs', '@prisma', '/generated/', '/platform/', '/infrastructure/', '/http/', '/application/'],
      },
    },
    {
      name: 'platform-does-not-depend-on-modules',
      comment: 'The shared kernel must not know business modules (except the permission registry).',
      severity: 'error',
      from: { path: '^apps/api/src/platform/', pathNot: 'permission-sync\\.service\\.ts$' },
      to: { path: '^apps/api/src/modules/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['generated/', '\\.spec\\.ts$'] },
    tsConfig: { fileName: 'apps/api/tsconfig.json' },
    tsPreCompilationDeps: true,
  },
};
