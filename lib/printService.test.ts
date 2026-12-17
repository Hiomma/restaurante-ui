import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadPrinterService,
  PRINTER_SERVICE_DOWNLOAD_FILENAME,
  PRINTER_SERVICE_DOWNLOAD_URL,
  toEtiquetaPayload,
} from './printService';
import api from './api';
import type { LabelData } from '@/app/components/LabelPreview/LabelPreview';

function label(overrides: Partial<LabelData> = {}): LabelData {
  return {
    key: 'k1',
    companyName: 'Restaurante Sabor',
    productName: 'Queijo',
    storage: 'Refrigerado',
    weightGrams: 1000,
    recebimentoDate: '2026-10-15',
    expiryDate: '2026-10-20',
    qrCode: 'ABC123',
    ...overrides,
  };
}

// Contrato POST /print/etiqueta do printer-service: o serviço imprime em
// ml quando recebe `unidade: "l"` e continua imprimindo "g" sem o campo.
describe('contrato da etiqueta nativa (printer-service)', () => {
  it('manda a unidade do produto junto do peso', () => {
    expect(toEtiquetaPayload(label({ unit: 'l', weightGrams: 1500 }))).toMatchObject({
      pesoGramas: 1500,
      unidade: 'l',
      quantidade: 1,
    });
  });

  it('unidade ausente ou kg mantém o comportamento antigo (só gramas)', () => {
    expect(toEtiquetaPayload(label()).unidade).toBeUndefined();
    expect(toEtiquetaPayload(label({ unit: 'kg' })).unidade).toBe('kg');
  });
});

// O zip fica atrás de `GET /downloads/...` (JWT) — o download é um fetch
// autenticado via axios, nunca um <a href> (que não manda Authorization).
describe('download do serviço de impressão', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('aponta para a rota /downloads da API (sobrescrevível por env)', () => {
    expect(PRINTER_SERVICE_DOWNLOAD_URL).toMatch(
      /\/downloads\/brinquedoteca-printer\.zip$/,
    );
    expect(PRINTER_SERVICE_DOWNLOAD_FILENAME).toBe('brinquedoteca-printer.zip');
  });

  it('baixa como blob pela sessão e salva com link temporário', async () => {
    const blob = new Blob(['zip'], { type: 'application/zip' });
    const getSpy = vi
      .spyOn(api, 'get')
      .mockResolvedValue({ data: blob } as never);

    const hrefs: string[] = [];
    const downloads: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:installer');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function (this: HTMLAnchorElement) {
        hrefs.push(this.getAttribute('href') ?? '');
        downloads.push(this.download);
      },
    );

    await downloadPrinterService();

    // O token da sessão vem do axios — por isso não é um <a href>.
    expect(getSpy).toHaveBeenCalledWith(PRINTER_SERVICE_DOWNLOAD_URL, {
      responseType: 'blob',
    });
    expect(hrefs).toEqual(['blob:installer']);
    expect(downloads).toEqual([PRINTER_SERVICE_DOWNLOAD_FILENAME]);
  });
});
