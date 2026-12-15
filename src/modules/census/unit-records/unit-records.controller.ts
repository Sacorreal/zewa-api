import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../../shared/http/request-meta.decorator';
import { auditActorOf } from '../../audit/audit-actor';
import { Capability } from '../../authorization/capability-keys';
import { RequireCapability } from '../../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../../auth/decorators/auth.decorators';
import { ListPetsQueryDto, PetDto } from '../dto/pet.dto';
import { ListVehiclesQueryDto, VehicleDto } from '../dto/vehicle.dto';
import { PetsService } from '../pets/pets.service';
import { VehiclesService } from '../vehicles/vehicles.service';

const READ = [Capability.CensusView, Capability.CensusManage] as const;

/** Vehículos y mascotas de las unidades (censo); requiere las capacidades del censo. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.CensusManage)
@Controller('tenant')
export class UnitRecordsController {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly pets: PetsService,
  ) {}

  @Get('census/vehicles')
  @RequireCapability(...READ)
  listVehicles(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListVehiclesQueryDto,
  ) {
    return this.vehicles.list(tenantId, query);
  }

  @Get('census/pets')
  @RequireCapability(...READ)
  listPets(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListPetsQueryDto,
  ) {
    return this.pets.list(tenantId, query);
  }

  @Get('properties/:propertyId/vehicles')
  @RequireCapability(...READ)
  vehiclesOf(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.vehicles.forProperty(tenantId, propertyId);
  }

  @Get('properties/:propertyId/pets')
  @RequireCapability(...READ)
  petsOf(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.pets.forProperty(tenantId, propertyId);
  }

  @Post('properties/:propertyId/vehicles')
  addVehicle(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: VehicleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.vehicles.add(
      tenantId,
      propertyId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Patch('vehicles/:id')
  updateVehicle(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VehicleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.vehicles.update(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Delete('vehicles/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeVehicle(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.vehicles.remove(tenantId, id, auditActorOf(principal, meta));
  }

  @Post('properties/:propertyId/pets')
  addPet(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: PetDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pets.add(
      tenantId,
      propertyId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Patch('pets/:id')
  updatePet(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PetDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pets.update(tenantId, id, dto, auditActorOf(principal, meta));
  }

  @Delete('pets/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removePet(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pets.remove(tenantId, id, auditActorOf(principal, meta));
  }
}
