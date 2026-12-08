import { SanctionCaseLinks } from './sanction-case-links';

describe('SanctionCaseLinks', () => {
  const links = new SanctionCaseLinks({
    secret: 'x'.repeat(32),
    appWebUrl: 'https://app.zewa.co/',
  });
  const processId = '0b7c7f8e-6a55-4b8e-9b40-0f6c1d2a3b4c';

  it('el token es estable y verificable', () => {
    const token = links.tokenFor(processId);
    expect(links.tokenFor(processId)).toBe(token);
    expect(links.processIdOf(token)).toBe(processId);
  });

  it('rechaza tokens alterados o de otro secreto', () => {
    const token = links.tokenFor(processId);
    const other = new SanctionCaseLinks({
      secret: 'y'.repeat(32),
      appWebUrl: 'https://app.zewa.co',
    });
    expect(links.processIdOf(`${token}x`)).toBeNull();
    expect(links.processIdOf(other.tokenFor(processId))).toBeNull();
    expect(
      links.processIdOf(
        token.replace(processId, '1b7c7f8e-6a55-4b8e-9b40-0f6c1d2a3b4c'),
      ),
    ).toBeNull();
    expect(links.processIdOf('no-es-un-token')).toBeNull();
  });

  it('arma las URL públicas del frontend', () => {
    const token = links.tokenFor(processId);
    expect(links.urlsFor(processId)).toEqual({
      caseStatusUrl: `https://app.zewa.co/expedientes/${token}`,
      defenseFormUrl: `https://app.zewa.co/expedientes/${token}/descargos`,
      appealFormUrl: `https://app.zewa.co/expedientes/${token}/reposicion`,
    });
  });
});
