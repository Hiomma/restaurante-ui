import { describe, expect, it } from 'vitest';
import { productSchema } from './validation';

// Base de um produto válida — só o campo opcional em teste varia.
const base = {
  name: 'Frango Porcionado',
  group: 'Aves',
  storageMethod: 'Refrigerado',
  shelfLifeDays: 7,
};

// `portionWeightGrams` (Peso da porção, g) é opcional/nullable e existe só
// para a previsão de produção: aceita ausência/null, inteiros >= 0 e rejeita
// negativos (e não inteiros — o DTO da API exige inteiro).
describe('productSchema — portionWeightGrams', () => {
  it('aceita a ausência do campo (opcional)', () => {
    expect(productSchema.safeParse(base).success).toBe(true);
  });

  it('aceita null (nullable) e inteiros >= 0', () => {
    expect(productSchema.safeParse({ ...base, portionWeightGrams: null }).success).toBe(true);
    expect(productSchema.safeParse({ ...base, portionWeightGrams: 0 }).success).toBe(true);
    expect(productSchema.safeParse({ ...base, portionWeightGrams: 150 }).success).toBe(true);
  });

  it('rejeita valores negativos', () => {
    const result = productSchema.safeParse({ ...base, portionWeightGrams: -10 });
    expect(result.success).toBe(false);
  });

  it('rejeita valores não inteiros (o campo é em gramas inteiras)', () => {
    const result = productSchema.safeParse({ ...base, portionWeightGrams: 12.5 });
    expect(result.success).toBe(false);
  });

  it('transforma NaN (input numérico vazio com valueAsNumber) em ausência', () => {
    expect(productSchema.safeParse({ ...base, portionWeightGrams: NaN }).success).toBe(true);
  });
});
