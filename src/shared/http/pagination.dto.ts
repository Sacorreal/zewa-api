import 'reflect-metadata';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const MAX_PAGE_SIZE = 100;

/** Paginación por página de los listados (`?page=&pageSize=`). */
export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize: number = 20;
}

export interface PaginatedView<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const pageOffset = ({ page, pageSize }: PaginationQueryDto): number =>
  (page - 1) * pageSize;
