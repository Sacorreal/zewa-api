import {
  parkingsOfRow,
  sameParkings,
  StructureCsv,
  type StructureLayout,
  unitValueChanges,
} from './structure-unit';

const layout = (parkingsPerUnit: number): StructureLayout => ({
  scheme: { sectionLabel: 'Manzana', unitLabel: 'Casa' },
  parkingsPerUnit,
});

const keysOf = (parkingsPerUnit: number) =>
  new StructureCsv(layout(parkingsPerUnit)).columns().map(({ key }) => key);

describe('structure-unit', () => {
  it('sin parqueaderos solo pide la ubicación y el coeficiente de la unidad', () => {
    expect(keysOf(0)).toEqual([
      'manzana',
      'casa',
      'coeficiente_casa',
      'expensa_comun',
    ]);
  });

  it('con un parqueadero por unidad no numera sus columnas', () => {
    expect(keysOf(1)).toEqual([
      'manzana',
      'casa',
      'coeficiente_casa',
      'expensa_comun',
      'numero_parqueadero',
      'coeficiente_parqueadero',
    ]);
  });

  it('con varios parqueaderos numera un par de columnas por cada uno', () => {
    expect(keysOf(2).slice(4)).toEqual([
      'numero_parqueadero_1',
      'coeficiente_parqueadero_1',
      'numero_parqueadero_2',
      'coeficiente_parqueadero_2',
    ]);
  });

  describe('parkingsOfRow', () => {
    const [first, second] = new StructureCsv(layout(2)).parkingColumns;

    it('omite los parqueaderos vacíos y conserva su posición', () => {
      const { parkings, errors } = parkingsOfRow(2, [
        { columns: first, cells: { number: null, coefficient: null } },
        { columns: second, cells: { number: 'P-2', coefficient: 0.05 } },
      ]);
      expect(errors).toEqual([]);
      expect(parkings).toEqual([
        { position: 2, number: 'P-2', coefficient: 0.05 },
      ]);
    });

    it('rechaza el coeficiente sin número y los números repetidos', () => {
      expect(
        parkingsOfRow(2, [
          { columns: first, cells: { number: null, coefficient: 0.05 } },
        ]).errors,
      ).toEqual([
        expect.objectContaining({ column: 'coeficiente_parqueadero_1' }),
      ]);
      expect(
        parkingsOfRow(2, [
          { columns: first, cells: { number: 'P-1', coefficient: null } },
          { columns: second, cells: { number: 'P-1', coefficient: null } },
        ]).errors,
      ).toEqual([expect.objectContaining({ column: 'numero_parqueadero_2' })]);
    });
  });

  it('solo cambia el coeficiente y la expensa con celdas con valor distinto', () => {
    const current = { coefficient: 0.5, monthlyFee: 350000 };
    expect(
      unitValueChanges({ coefficient: null, monthlyFee: 350000 }, current),
    ).toBeNull();
    expect(
      unitValueChanges({ coefficient: null, monthlyFee: 400000 }, current),
    ).toEqual({ monthlyFee: 400000 });
  });

  it('compara los parqueaderos por posición, número y coeficiente', () => {
    const current = [{ position: 1, number: 'P-1', coefficient: 0.05 }];
    expect(sameParkings(current, [{ ...current[0] }])).toBe(true);
    expect(sameParkings(current, [{ ...current[0], coefficient: null }])).toBe(
      false,
    );
  });
});
