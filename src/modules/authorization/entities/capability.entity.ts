import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CAPABILITY_LIMITS } from '../capability-keys';

export const CAPABILITY_KEY_UNIQUE = 'UQ_capabilities_key';

/**
 * Permiso atómico del catálogo global (solo lo amplía el SUPERADMIN). Las de
 * sistema las consulta el código: no se borran y su clave no cambia.
 */
@Entity('capabilities')
@Unique(CAPABILITY_KEY_UNIQUE, ['key'])
export class Capability {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: CAPABILITY_LIMITS.key })
  key: string;

  @Column({ type: 'varchar', length: CAPABILITY_LIMITS.domain })
  domain: string;

  @Column({ type: 'varchar', length: CAPABILITY_LIMITS.name })
  name: string;

  @Column({
    type: 'varchar',
    length: CAPABILITY_LIMITS.description,
    default: '',
  })
  description: string;

  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
