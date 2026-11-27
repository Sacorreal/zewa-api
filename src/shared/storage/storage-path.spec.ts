import {
  assertKeyInScope,
  buildScopedKey,
  PLATFORM_SCOPE,
} from './storage-path';
import { tenantScope } from './tenant-storage-path';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';

describe('ámbito de plataforma', () => {
  it('ubica los archivos bajo platform/<categoría>/ con prefijo único', () => {
    expect(
      buildScopedKey(PLATFORM_SCOPE, 'documents', 'Ley 675 de 2001.pdf'),
    ).toMatch(/^platform\/documents\/[0-9a-f-]{36}-ley-675-de-2001\.pdf$/);
  });

  it('solo admite sus categorías', () => {
    expect(() =>
      buildScopedKey(PLATFORM_SCOPE, 'branding', 'logo.png'),
    ).toThrow('Categoría de storage desconocida');
  });

  it.each([
    `tenants/${TENANT_ID}/documents/reglamento.pdf`,
    'platform/../tenants/x/documents/a.pdf',
    'platform/',
  ])('rechaza la key "%s"', (key) => {
    expect(() => assertKeyInScope(PLATFORM_SCOPE, key)).toThrow(
      'no pertenece a la plataforma',
    );
  });

  it('un tenant no puede operar archivos de la plataforma', () => {
    expect(() =>
      assertKeyInScope(tenantScope(TENANT_ID), 'platform/documents/ley.pdf'),
    ).toThrow('no pertenece al tenant');
  });
});
