/**
 * Botão de download do serviço de impressão.
 *
 * A rota `/downloads` exige SESSÃO (JWT), então o botão dispara um fetch
 * autenticado (`downloadPrinterService`) em vez de um `<a href>` — é ele que o
 * usuário clica no passo anterior à impressão da etiqueta quando o serviço
 * ainda não está instalado.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import PrinterServiceDownload from './PrinterServiceDownload';
import {
  downloadPrinterService,
  PRINTER_SERVICE_DOWNLOAD_FILENAME,
  PRINTER_SERVICE_DOWNLOAD_URL,
} from '@/lib/printService';

vi.mock('@/lib/printService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/printService')>()),
  downloadPrinterService: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => {
  cleanup();
  vi.mocked(downloadPrinterService).mockClear();
});

describe('PrinterServiceDownload', () => {
  it('downloads the installer through the session (authenticated fetch)', async () => {
    render(<PrinterServiceDownload />);

    screen.getByRole('button', { name: 'Baixar serviço de impressão' }).click();

    // O token da sessão vem do axios dentro de downloadPrinterService —
    // por isso não é um <a href>.
    await waitFor(() => expect(downloadPrinterService).toHaveBeenCalledTimes(1));
  });

  it('supports a custom label and the small size used next to the print buttons', () => {
    render(<PrinterServiceDownload size="small" label="Baixar" />);

    const button = screen.getByRole('button', { name: 'Baixar' });
    expect(button.className).toContain('MuiButton-sizeSmall');
  });

  it('uses the default download URL (env override falls back to the API route)', () => {
    expect(PRINTER_SERVICE_DOWNLOAD_URL).toMatch(
      /\/downloads\/brinquedoteca-printer\.zip$/,
    );
    expect(PRINTER_SERVICE_DOWNLOAD_FILENAME).toBe(
      'brinquedoteca-printer.zip',
    );
  });
});
