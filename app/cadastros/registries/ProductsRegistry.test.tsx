/**
 * Tests for ProductsRegistry — the optional "Peso da porção (g)" field
 * (`portionWeightGrams`):
 * - the field is rendered ONLY when the selected category is 'Porcionado'
 *   (it feeds the production forecast, never the portioning math);
 * - the payload is wired like the sibling numeric fields: a filled value is
 *   sent as an integer, an empty input (NaN from valueAsNumber) or a hidden
 *   field is sent as `null` — never NaN;
 * - negative values are rejected by validation, so nothing is submitted.
 *
 * All data hooks from '@/lib/queries' are mocked so the test is deterministic.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarProvider } from 'notistack';

const { createProductMock } = vi.hoisted(() => ({
  createProductMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/queries', () => {
  const mutation = (fn: typeof createProductMock) => ({
    mutate: fn,
    mutateAsync: fn,
    isPending: false,
  });
  return {
    useProducts: () => ({ data: [], isLoading: false }),
    useGroups: () => ({ data: [{ _id: 'g1', name: 'Carnes' }], isLoading: false }),
    useCreateProduct: () => mutation(createProductMock),
    useUpdateProduct: () => mutation(vi.fn()),
    useDeleteProduct: () => mutation(vi.fn()),
  };
});

import ProductsRegistry from './ProductsRegistry';

function renderRegistry() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SnackbarProvider>
        <ProductsRegistry />
      </SnackbarProvider>
    </QueryClientProvider>,
  );
}

/** Opens a MUI (non-native) select and picks an option by accessible name. */
async function pickSelectOption(selectTrigger: HTMLElement, optionName: string) {
  fireEvent.mouseDown(selectTrigger);
  let option: HTMLElement | null = null;
  try {
    option = await screen.findByRole('option', { name: optionName }, { timeout: 5000 });
  } catch {
    fireEvent.click(selectTrigger);
    option = await screen.findByRole('option', { name: optionName }, { timeout: 5000 });
  }
  fireEvent.click(option!);
  // Wait for the menu to fully unmount so the next open never stacks menus
  // (duplicate options would break the following findByRole).
  await waitFor(() => expect(screen.queryAllByRole('option')).toHaveLength(0), {
    timeout: 5000,
  });
}

async function openCreateDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Novo Produto' }));
  return await screen.findByRole('dialog', { name: 'Novo Produto' }, { timeout: 5000 });
}

/** Fills everything the product schema requires (nome, grupo, armazenamento, validade). */
async function fillRequiredFields(dialog: HTMLElement) {
  const nameInput = dialog.querySelector('input[name="name"]') as HTMLInputElement;
  expect(nameInput).toBeTruthy();
  fireEvent.change(nameInput, { target: { value: 'Frango Porcionado' } });

  const selects = dialog.querySelectorAll('.MuiSelect-select');
  await pickSelectOption(selects[0] as HTMLElement, 'Carnes'); // Grupo
  await pickSelectOption(selects[2] as HTMLElement, 'Refrigerado'); // Armazenamento

  const shelfLifeInput = dialog.querySelector(
    'input[name="shelfLifeDays"]',
  ) as HTMLInputElement;
  expect(shelfLifeInput).toBeTruthy();
  fireEvent.change(shelfLifeInput, { target: { value: '7' } });
}

/** Picks the "Categoria" select (2nd select inside the dialog). */
async function pickCategory(dialog: HTMLElement, optionName: string) {
  const categorySelect = dialog.querySelectorAll('.MuiSelect-select')[1] as HTMLElement;
  await pickSelectOption(categorySelect, optionName);
}

/** The "Peso da porção (g)" input. */
function weightInput(dialog: HTMLElement) {
  const input = dialog.querySelector('input[name="portionWeightGrams"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  return input;
}

beforeEach(() => {
  createProductMock.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('ProductsRegistry — Peso da porção (g)', () => {
  it('shows the field only for the "Porcionado" category', async () => {
    renderRegistry();
    const dialog = await openCreateDialog();

    // Default category is 'Materia Prima': the field must not exist yet.
    expect(within(dialog).queryByText('Peso da porção (g)')).toBeNull();

    await pickCategory(dialog, 'Porcionado');
    expect(
      await within(dialog).findByText('Peso da porção (g)', {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(within(dialog).getByText('Usado apenas na previsão de produção')).toBeTruthy();

    // Back to 'Materia Prima': the field disappears again.
    await pickCategory(dialog, 'Matéria Prima');
    await waitFor(
      () => expect(within(dialog).queryByText('Peso da porção (g)')).toBeNull(),
      { timeout: 5000 },
    );
  });

  it('submits portionWeightGrams when filled for a "Porcionado" product', async () => {
    renderRegistry();
    const dialog = await openCreateDialog();
    await fillRequiredFields(dialog);
    await pickCategory(dialog, 'Porcionado');

    fireEvent.change(weightInput(dialog), { target: { value: '150' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(createProductMock).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    const payload = createProductMock.mock.calls[0][0];
    expect(payload).toEqual(
      expect.objectContaining({ portionWeightGrams: 150, category: 'Porcionado' }),
    );
    expect(Number.isNaN(payload.portionWeightGrams)).toBe(false);
  });

  it('sends null (not NaN) when the input is cleared or the field is hidden', async () => {
    renderRegistry();
    const dialog = await openCreateDialog();
    await fillRequiredFields(dialog);
    await pickCategory(dialog, 'Porcionado');

    // Filled then cleared: empty numeric input → valueAsNumber NaN → null.
    fireEvent.change(weightInput(dialog), { target: { value: '150' } });
    fireEvent.change(weightInput(dialog), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(createProductMock).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    expect(createProductMock.mock.calls[0][0].portionWeightGrams).toBeNull();

    // Hidden field (Matéria Prima): the payload still carries an explicit null.
    createProductMock.mockClear();
    // Wait for the first dialog to fully unmount before reopening, otherwise
    // two dialogs named "Novo Produto" coexist during the exit transition.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Novo Produto' }));
    const dialog2 = await screen.findByRole('dialog', { name: 'Novo Produto' });
    await fillRequiredFields(dialog2);
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(createProductMock).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    expect(createProductMock.mock.calls[0][0].portionWeightGrams).toBeNull();
  });

  it('rejects a negative weight: validation blocks the submit', async () => {
    renderRegistry();
    const dialog = await openCreateDialog();
    await fillRequiredFields(dialog);
    await pickCategory(dialog, 'Porcionado');

    fireEvent.change(weightInput(dialog), { target: { value: '-5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar' }));

    // Zod's min(0) message renders inline and the mutation never fires.
    expect(
      await within(dialog).findByText(
        'Too small: expected number to be >=0',
        {},
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    expect(createProductMock).not.toHaveBeenCalled();
  });
});
