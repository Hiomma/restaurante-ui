'use client';

import { useState } from 'react';
import {
  Button,
  CircularProgress,
  type SxProps,
  type Theme,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { useSnackbar } from 'notistack';
import { downloadPrinterService } from '@/lib/printService';
import { colors } from '@/lib/design-system';

interface PrinterServiceDownloadProps {
  /** Tamanho do botão — `small` junto aos botões de imprimir das telas. */
  size?: 'small' | 'medium';
  /** Rótulo do botão. */
  label?: string;
  /** `sx` extra do MUI, mesclado sobre o estilo padrão. */
  sx?: SxProps<Theme>;
}

/**
 * Botão que baixa o Brinquedoteca Printer Service (zip da rota `/downloads`
 * da API do restaurante).
 *
 * A rota exige SESSÃO (JWT), então o download é um fetch autenticado — um
 * `<a href>` não enviaria o `Authorization` e levaria 401. Exibido no passo
 * ANTES de imprimir a etiqueta — cabeçalho da tela Impressão e junto aos
 * botões de imprimir (Recebimento, Porcionamento, reimpressão no Histórico) —
 * de onde o usuário baixa o serviço quando ele ainda não está instalado na
 * máquina que imprime.
 */
export default function PrinterServiceDownload({
  size = 'medium',
  label = 'Baixar serviço de impressão',
  sx,
}: PrinterServiceDownloadProps) {
  const { enqueueSnackbar } = useSnackbar();
  const [downloading, setDownloading] = useState(false);
  const extraSx = sx ? (Array.isArray(sx) ? sx : [sx]) : [];

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadPrinterService();
      enqueueSnackbar('Serviço de impressão baixado.', { variant: 'success' });
    } catch {
      // Sessão expirada cai no interceptor (redireciona para o login); aqui
      // só sobra a falha de rede/serviço.
      enqueueSnackbar('Erro ao baixar o serviço de impressão.', {
        variant: 'error',
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Button
      variant="outlined"
      size={size}
      disabled={downloading}
      startIcon={
        downloading ? (
          <CircularProgress size={size === 'small' ? 14 : 18} color="inherit" />
        ) : (
          <DownloadIcon fontSize={size === 'small' ? 'small' : 'medium'} />
        )
      }
      onClick={() => void handleDownload()}
      sx={[
        { textTransform: 'none', color: colors.gray[700], borderColor: colors.border.default },
        ...extraSx,
      ]}
    >
      {label}
    </Button>
  );
}
