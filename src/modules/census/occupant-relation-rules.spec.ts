import { PropertyRelation } from '../properties/entities/property-occupant.entity';
import { relationDetailsError } from './occupant-relation-rules';

describe('relationDetailsError', () => {
  it('admite la fecha de llegada de arrendatarios y residentes y el parentesco de residentes', () => {
    expect(
      relationDetailsError(PropertyRelation.Lessee, {
        arrivalOn: '2024-01-01',
      }),
    ).toBeNull();
    expect(
      relationDetailsError(PropertyRelation.Resident, {
        arrivalOn: '2024-01-01',
        kinship: 'CHILD',
      }),
    ).toBeNull();
  });

  it('rechaza los datos que la relación no admite', () => {
    expect(
      relationDetailsError(PropertyRelation.Owner, { arrivalOn: '2024-01-01' }),
    ).toEqual({
      field: 'arrivalOn',
      message: 'La fecha de llegada solo aplica a arrendatarios y residentes.',
    });
    expect(
      relationDetailsError(PropertyRelation.Lessee, { kinship: 'CHILD' }),
    ).toMatchObject({ field: 'kinship' });
    expect(
      relationDetailsError(PropertyRelation.Owner, {
        arrivalOn: null,
        kinship: null,
      }),
    ).toBeNull();
  });
});
