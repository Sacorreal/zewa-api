import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantContext } from '../../auth/auth.types';
import { Capability } from '../capability-keys';
import { CapabilityGuard } from './capability.guard';

function contextWith(
  required: string[] | undefined,
  tenantContext?: Partial<TenantContext>,
): { guard: CapabilityGuard; context: ExecutionContext } {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(required),
  } as unknown as Reflector;
  const context = {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => ({ tenantContext }) }),
  } as unknown as ExecutionContext;
  return { guard: new CapabilityGuard(reflector), context };
}

describe('CapabilityGuard', () => {
  it('deja pasar las rutas sin @RequireCapability', () => {
    const { guard, context } = contextWith(undefined);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('basta con una de las capacidades exigidas', () => {
    const { guard, context } = contextWith(
      [Capability.CensusView, Capability.CensusManage],
      { capabilities: [Capability.CensusManage] },
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rechaza con CAPABILITY_DENIED si ningún rol la otorga', () => {
    const { guard, context } = contextWith([Capability.CensusManage], {
      capabilities: [Capability.CensusView],
    });
    try {
      guard.canActivate(context);
      fail('Debió rechazar');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'CAPABILITY_DENIED',
      });
    }
  });

  it('sin conjunto resuelto no concede nada', () => {
    const { guard, context } = contextWith([Capability.CensusView]);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
