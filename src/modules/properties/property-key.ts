import type { Property } from './entities/property.entity';

/** Torre y apartamento ya normalizados identifican el inmueble dentro del conjunto. */
export const propertyKey = ({
  tower,
  unit,
}: Pick<Property, 'tower' | 'unit'>): string => JSON.stringify([tower, unit]);
