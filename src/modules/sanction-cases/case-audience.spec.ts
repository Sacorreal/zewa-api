import { caseAudience } from './case-audience';
import { SanctionRecipientRole } from './entities/sanction-notification.entity';
import { RespondentCapacity } from './respondent-capacity';

const owner = { membershipId: 'o1', name: 'Olga Pérez', email: 'olga@test.co' };
const ownerWithoutEmail = {
  membershipId: 'o2',
  name: 'Óscar Gil',
  email: null,
};
const lessee = { membershipId: 'l1', name: 'Luis Mora', email: 'luis@test.co' };
const proxy = {
  role: SanctionRecipientRole.Proxy,
  name: 'Pedro Ríos',
  email: 'pedro@test.co',
};

describe('caseAudience', () => {
  it('con propietarios responsables notifica a ellos y a sus apoderados, sin copias (IPA)', () => {
    const audience = caseAudience(
      {
        capacity: RespondentCapacity.Owner,
        respondents: [owner, ownerWithoutEmail],
        owners: [owner, ownerWithoutEmail],
      },
      [proxy],
    );
    expect(audience.principals).toEqual([
      {
        role: SanctionRecipientRole.Owner,
        name: 'Olga Pérez',
        email: 'olga@test.co',
      },
      proxy,
    ]);
    expect(audience.informed).toEqual([]);
  });

  it('con arrendatarios responsables envía copia informativa a propietarios y apoderados', () => {
    const audience = caseAudience(
      {
        capacity: RespondentCapacity.Lessee,
        respondents: [lessee],
        owners: [owner, ownerWithoutEmail],
      },
      [proxy],
    );
    expect(audience.principals).toEqual([
      {
        role: SanctionRecipientRole.Lessee,
        name: 'Luis Mora',
        email: 'luis@test.co',
      },
    ]);
    expect(audience.informed).toEqual([
      {
        role: SanctionRecipientRole.OwnerCopy,
        name: 'Olga Pérez',
        email: 'olga@test.co',
      },
      { ...proxy, role: SanctionRecipientRole.ProxyCopy },
    ]);
  });

  it('deja fuera a las personas sin correo (se notifican en físico)', () => {
    const audience = caseAudience(
      {
        capacity: RespondentCapacity.Owner,
        respondents: [ownerWithoutEmail],
        owners: [ownerWithoutEmail],
      },
      [],
    );
    expect(audience.principals).toEqual([]);
  });
});
