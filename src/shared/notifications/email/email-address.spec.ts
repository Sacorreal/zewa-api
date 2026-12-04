import { emailAddressOf, withDisplayName } from './email-address';

describe('email-address', () => {
  it('extrae la dirección con o sin nombre visible', () => {
    expect(emailAddressOf('ZEWA <no-reply@zewa.co>')).toBe('no-reply@zewa.co');
    expect(emailAddressOf(' no-reply@zewa.co ')).toBe('no-reply@zewa.co');
  });

  it('cambia el nombre visible conservando la dirección', () => {
    expect(
      withDisplayName('ZEWA <no-reply@zewa.co>', 'Conjunto Los Pinos'),
    ).toBe('"Conjunto Los Pinos" <no-reply@zewa.co>');
  });

  it('sanea caracteres que romperían la cabecera', () => {
    expect(
      withDisplayName('no-reply@zewa.co', 'Los "Pinos"\\\r\nBcc: x@y.co <z>'),
    ).toBe('"Los Pinos Bcc: x@y.co z" <no-reply@zewa.co>');
  });
});
