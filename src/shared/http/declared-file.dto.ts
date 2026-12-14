import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from './transforms';

export const DECLARED_FILE_LIMITS = {
  fileName: 255,
  contentType: 255,
} as const;

/** Archivo declarado para la subida directa: viaja del navegador al storage. */
export class DeclaredFileDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre del archivo.' })
  @MaxLength(DECLARED_FILE_LIMITS.fileName)
  fileName: string;

  /** Vacío si el navegador no reconoce el formato. */
  @IsOptional()
  @IsString()
  @MaxLength(DECLARED_FILE_LIMITS.contentType)
  contentType?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'El archivo está vacío.' })
  sizeBytes: number;
}
