import { AGENCY_NAME_WITHOUT_AGENCY, resolveAgency } from './property-agency';

const NONE = { managedByAgency: false, agencyName: null };
const ANDES = { managedByAgency: true, agencyName: 'Andes' };

describe('resolveAgency', () => {
  it('sin enviar nada conserva lo registrado', () => {
    expect(resolveAgency(ANDES, {})).toEqual({ agency: ANDES });
  });

  it('un nombre marca la inmobiliaria y quitarla borra el nombre', () => {
    expect(resolveAgency(NONE, { agencyName: 'Andes' })).toEqual({
      agency: ANDES,
    });
    expect(resolveAgency(ANDES, { managedByAgency: false })).toEqual({
      agency: NONE,
    });
  });

  it('marcar «no» con un nombre es un error', () => {
    expect(
      resolveAgency(NONE, { managedByAgency: false, agencyName: 'Andes' }),
    ).toEqual({ error: AGENCY_NAME_WITHOUT_AGENCY });
  });
});
