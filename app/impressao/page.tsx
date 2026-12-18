'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck';
import SaveIcon from '@mui/icons-material/Save';
import CloseIcon from '@mui/icons-material/Close';
import { colors } from '@/lib/design-system';
import LoggedLayout from '../components/LoggedLayout/LoggedLayout';
import ConfirmDialog from '../components/ConfirmDialog/ConfirmDialog';
import PrinterServiceDownload from '../components/PrinterServiceDownload/PrinterServiceDownload';
import { useMe, useUpdateMe } from '@/lib/queries';
import {
  checkPrinterServiceHealth,
  fetchPrintersConfig,
  resolvePrinterServiceBaseUrl,
  savePrintersConfig,
  testPrinter,
  type PrinterClass,
  type PrinterConnection,
  type PrinterEntry,
  type PrinterTestResult,
  type PrintersConfig,
} from '@/lib/printService';

const containedSx = {
  textTransform: 'none',
  borderRadius: 1.5,
  bgcolor: colors.brand.navy,
  px: 2.5,
  boxShadow: 'none',
  '&:hover': { bgcolor: colors.brand.navyDark, boxShadow: 'none' },
} as const;

const outlinedSx = {
  textTransform: 'none',
  color: colors.gray[700],
  borderColor: colors.border.default,
  bgcolor: colors.common.white,
  borderRadius: 1.5,
  px: 2.5,
  '&:hover': { borderColor: colors.border.strong, bgcolor: colors.surface.muted },
} as const;

const fieldGridSx = {
  display: 'grid',
  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' },
  gap: 1.5,
} as const;

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function classLabel(cls: PrinterClass): string {
  return cls === 'cupom' ? 'Cupom' : 'Etiqueta';
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function newPrinterId(name: string, taken: string[]): string {
  const base = slugify(name) || 'impresora';
  let id = base;
  let n = 2;
  while (taken.includes(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

function blankPrinter(
  name: string,
  cls: PrinterClass,
  connection: PrinterConnection,
  taken: string[],
): PrinterEntry {
  return {
    id: newPrinterId(name, taken),
    name,
    class: cls,
    connection,
    tcpHost: '',
    tcpPort: 9100,
    queueName: '',
    localType: '',
    serialPort: 'COM1',
    baudRate: 9600,
    model: '',
    dpi: 203,
    labelWidthMm: 58,
    labelHeightMm: 50,
    darkness: 10,
    offsetXMm: 0,
    offsetYMm: 0,
    asciiOnly: false,
  };
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="body2" fontWeight={600} sx={{ mb: 0.75 }}>
      {children}
    </Typography>
  );
}

/**
 * Tela "Impressão": endereço do printer-service (company.printerServiceIp)
 * + registro de impressoras do serviço (GET/PUT /config/printers) — quem
 * imprime o quê (matriz por classe) e o IP, quando a impressora é de rede.
 */
export default function ImpressaoPage() {
  const { enqueueSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  const { data: me, isLoading: meLoading } = useMe();
  const updateMe = useUpdateMe();

  // Endereço do serviço: vem do cadastro da empresa; vazio = localhost.
  const savedIp = me?.company?.printerServiceIp ?? '';
  const base = resolvePrinterServiceBaseUrl(savedIp);
  const [serviceIp, setServiceIp] = useState(savedIp);
  const [health, setHealth] = useState<{ ok: boolean; msg: string } | null>(null);
  useEffect(() => {
    setServiceIp(savedIp);
  }, [savedIp]);

  // ---- Registro de impressoras ----
  const configQuery = useQuery({
    queryKey: ['printers-config', base],
    queryFn: () => fetchPrintersConfig(base),
    retry: 1,
    staleTime: 15_000,
  });
  const [draft, setDraft] = useState<PrintersConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (configQuery.data && !dirty) {
      setDraft(configQuery.data);
    }
  }, [configQuery.data, dirty]);

  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, PrinterTestResult>>({});
  const [deleteTarget, setDeleteTarget] = useState<PrinterEntry | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addClass, setAddClass] = useState<PrinterClass>('etiqueta');
  const [addConnection, setAddConnection] = useState<PrinterConnection>('network');
  const [saving, setSaving] = useState(false);

  const patchDraft = (fn: (config: PrintersConfig) => PrintersConfig) => {
    setDraft((current) => (current ? fn(current) : current));
    setDirty(true);
  };

  const updatePrinter = (id: string, patch: Partial<PrinterEntry>) =>
    patchDraft((config) => ({
      ...config,
      printers: config.printers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));

  const setDefaultPrinter = (cls: PrinterClass, id: string) =>
    patchDraft((config) => ({ ...config, defaults: { ...config.defaults, [cls]: id } }));

  const removePrinter = (printer: PrinterEntry) => {
    if (draft?.defaults[printer.class] === printer.id) {
      enqueueSnackbar(
        `Esta é a impressora padrão de ${classLabel(printer.class).toLowerCase()}. ` +
          'Escolha outra padrão antes de remover.',
        { variant: 'warning' },
      );
      return;
    }
    setDeleteTarget(printer);
  };

  const confirmRemove = () => {
    if (!deleteTarget) return;
    const removedId = deleteTarget.id;
    patchDraft((config) => ({
      ...config,
      printers: config.printers.filter((p) => p.id !== removedId),
    }));
    setTestResults((results) => {
      const next = { ...results };
      delete next[removedId];
      return next;
    });
    setDeleteTarget(null);
  };

  const handleAdd = () => {
    const name = addName.trim();
    if (!name) return;
    patchDraft((config) => ({
      ...config,
      printers: [...config.printers, blankPrinter(name, addClass, addConnection, config.printers.map((p) => p.id))],
    }));
    setAddOpen(false);
    setAddName('');
    setAddClass('etiqueta');
    setAddConnection('network');
  };

  const runTest = async (printer: PrinterEntry) => {
    setTesting((t) => ({ ...t, [printer.id]: true }));
    try {
      const result = await testPrinter(printer, base);
      setTestResults((r) => ({ ...r, [printer.id]: result }));
    } catch (err) {
      setTestResults((r) => ({
        ...r,
        [printer.id]: { ok: false, error: errorMessage(err, 'Falha ao testar a impressora.'), destino: '' },
      }));
    } finally {
      setTesting((t) => ({ ...t, [printer.id]: false }));
    }
  };

  const saveConfig = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const saved = await savePrintersConfig(draft, base);
      setDraft(saved);
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ['printers-config'] });
      enqueueSnackbar('Impressoras salvas com sucesso!', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(errorMessage(err, 'Erro ao salvar as impressoras.'), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const saveServiceIp = async () => {
    try {
      await updateMe.mutateAsync({
        company: { ...me?.company, printerServiceIp: serviceIp.trim() },
      });
      queryClient.invalidateQueries({ queryKey: ['printers-config'] });
      enqueueSnackbar('IP do serviço de impressão salvo.', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(errorMessage(err, 'Erro ao salvar o IP do serviço.'), { variant: 'error' });
    }
  };

  const runHealthTest = async () => {
    const ok = await checkPrinterServiceHealth(resolvePrinterServiceBaseUrl(serviceIp.trim()));
    setHealth(
      ok
        ? { ok: true, msg: 'Serviço ativo e respondendo.' }
        : {
            ok: false,
            msg: 'Serviço não respondeu. Confira o IP e se o serviço de impressão está rodando.',
          },
    );
  };

  const printers = draft?.printers ?? [];
  const defaults = draft?.defaults ?? {};
  const printersOf = (cls: PrinterClass) => printers.filter((p) => p.class === cls);

  return (
    <LoggedLayout>
      {/* Cabeçalho */}
      <Box
        sx={{
          mb: 3,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              bgcolor: colors.brand.navyTint,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <PrintIcon sx={{ color: colors.brand.navy, fontSize: 22 }} />
          </Box>
          <Box>
            <Typography variant="h5" fontWeight="bold">
              Impressão
            </Typography>
            <Typography variant="body2" sx={{ color: colors.gray[500] }}>
              Serviço de impressão, impressoras e endereço da rede
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
          <PrinterServiceDownload sx={outlinedSx} />
          <Button
            variant="outlined"
            startIcon={<NetworkCheckIcon />}
            onClick={runHealthTest}
            sx={outlinedSx}
          >
            Testar serviço
          </Button>
        </Box>
      </Box>

      {health && (
        <Alert severity={health.ok ? 'success' : 'error'} sx={{ mb: 3 }}>
          {health.msg}
        </Alert>
      )}

      {/* Serviço de impressão (endereço) */}
      <Card sx={{ p: 3, mb: 3 }}>
        <Typography variant="h6" fontWeight="bold" sx={{ mb: 0.5 }}>
          Serviço de impressão
        </Typography>
        <Typography variant="body2" sx={{ color: colors.gray[500], mb: 2 }}>
          Máquina que roda o Brinquedoteca Printer Service (a mesma usada pela Brinquedoteca).
          Deixe em branco para usar esta máquina (127.0.0.1).
        </Typography>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <TextField
            label="IP do serviço de impressão"
            value={serviceIp}
            onChange={(e) => setServiceIp(e.target.value)}
            placeholder="127.0.0.1"
            helperText="Ex.: 192.168.1.50 — IP da máquina com a impressora conectada"
            size="small"
            sx={{ minWidth: 280 }}
          />
          <Button
            variant="contained"
            startIcon={<SaveIcon />}
            onClick={saveServiceIp}
            disabled={updateMe.isPending || meLoading || serviceIp.trim() === savedIp}
            sx={containedSx}
          >
            Salvar
          </Button>
        </Box>
        {meLoading && (
          <Typography variant="caption" sx={{ color: colors.gray[400] }}>
            Carregando…
          </Typography>
        )}
      </Card>

      {/* Registro de impressoras */}
      <Card sx={{ p: 3 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            flexWrap: 'wrap',
            mb: 2,
          }}
        >
          <Box>
            <Typography variant="h6" fontWeight="bold">
              Impressoras
            </Typography>
            <Typography variant="body2" sx={{ color: colors.gray[500] }}>
              Toda impressora de etiqueta imprime qualquer design de etiqueta (ex.: a etiqueta do
              restaurante) e toda impressora de cupom qualquer cupom — a matriz é por classe.
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1.5 }}>
            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              onClick={() => setAddOpen(true)}
              sx={outlinedSx}
            >
              Adicionar impressora
            </Button>
            <Button
              variant="contained"
              startIcon={<SaveIcon />}
              onClick={saveConfig}
              disabled={!dirty || saving || !draft}
              sx={containedSx}
            >
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </Box>
        </Box>

        {configQuery.isLoading && (
          <Typography variant="body2" sx={{ color: colors.gray[500], py: 2 }}>
            Carregando impressoras…
          </Typography>
        )}

        {configQuery.isError && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => configQuery.refetch()}>
                Tentar novamente
              </Button>
            }
            sx={{ mb: 2 }}
          >
            {errorMessage(
              configQuery.error,
              'Serviço de impressão indisponível. Verifique o IP acima e se o serviço está rodando.',
            )}
          </Alert>
        )}

        {draft && (
          <>
            {/* Padrão por classe */}
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                gap: 2,
                mb: 2,
              }}
            >
              {(['etiqueta', 'cupom'] as PrinterClass[]).map((cls) => (
                <FormControl key={cls} size="small" disabled={printersOf(cls).length === 0}>
                  <InputLabel id={`default-${cls}-label`}>
                    Impressora padrão — {classLabel(cls)}
                  </InputLabel>
                  <Select
                    labelId={`default-${cls}-label`}
                    label={`Impressora padrão — ${classLabel(cls)}`}
                    value={defaults[cls] ?? ''}
                    onChange={(e) => setDefaultPrinter(cls, e.target.value)}
                  >
                    {printersOf(cls).map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              ))}
            </Box>

            <Divider sx={{ mb: 2 }} />

            {/* Lista de impressoras */}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {printers.map((printer) => {
                const result = testResults[printer.id];
                const isTesting = !!testing[printer.id];
                const isDefault = defaults[printer.class] === printer.id;
                return (
                  <Box
                    key={printer.id}
                    sx={{
                      border: `1px solid ${colors.border.default}`,
                      borderRadius: 2,
                      p: 2,
                      bgcolor: colors.surface.subtle,
                    }}
                  >
                    {/* linha 1: nome, classe, conexão, ações */}
                    <Box
                      sx={{
                        display: 'flex',
                        gap: 1.5,
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        mb: 1.5,
                      }}
                    >
                      <TextField
                        label="Nome"
                        value={printer.name}
                        onChange={(e) => updatePrinter(printer.id, { name: e.target.value })}
                        size="small"
                        sx={{ minWidth: 200, flex: 1 }}
                      />
                      <Chip
                        label={classLabel(printer.class)}
                        size="small"
                        sx={{
                          fontWeight: 600,
                          bgcolor:
                            printer.class === 'etiqueta'
                              ? colors.brand.navyTint
                              : colors.status.neutralTint,
                          color: printer.class === 'etiqueta' ? colors.brand.navy : colors.gray[700],
                        }}
                      />
                      {isDefault && (
                        <Chip
                          label="Padrão"
                          size="small"
                          sx={{
                            fontWeight: 600,
                            bgcolor: colors.status.successTint,
                            color: colors.status.success,
                          }}
                        />
                      )}
                      <ToggleButtonGroup
                        exclusive
                        size="small"
                        value={printer.connection}
                        onChange={(_e, value: PrinterConnection | null) =>
                          value && updatePrinter(printer.id, { connection: value })
                        }
                      >
                        <ToggleButton value="network">Rede</ToggleButton>
                        <ToggleButton value="local">Local</ToggleButton>
                      </ToggleButtonGroup>
                      <Box sx={{ flex: 1 }} />
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<NetworkCheckIcon />}
                        onClick={() => runTest(printer)}
                        disabled={isTesting}
                        sx={outlinedSx}
                      >
                        {isTesting ? 'Testando…' : 'Testar'}
                      </Button>
                      <IconButton
                        size="small"
                        onClick={() => removePrinter(printer)}
                        sx={{ color: colors.status.dangerStrong }}
                        aria-label={`Remover ${printer.name}`}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>

                    {/* linha 2: destino conforme conexão */}
                    {printer.connection === 'network' ? (
                      <Box sx={fieldGridSx}>
                        <TextField
                          label="IP da impressora"
                          value={printer.tcpHost}
                          onChange={(e) => updatePrinter(printer.id, { tcpHost: e.target.value })}
                          placeholder="10.10.10.27"
                          size="small"
                        />
                        <TextField
                          label="Porta"
                          type="number"
                          value={printer.tcpPort}
                          onChange={(e) =>
                            updatePrinter(printer.id, { tcpPort: Number(e.target.value) || 9100 })
                          }
                          size="small"
                        />
                      </Box>
                    ) : printer.class === 'etiqueta' ? (
                      <Box sx={fieldGridSx}>
                        <TextField
                          label="Fila do Windows (USB)"
                          value={printer.queueName}
                          onChange={(e) => updatePrinter(printer.id, { queueName: e.target.value })}
                          placeholder='Ex.: "Elgin L42 Pro"'
                          size="small"
                          helperText="Nome exato da fila (Painel → Impressoras)"
                        />
                      </Box>
                    ) : (
                      <Box sx={fieldGridSx}>
                        <FormControl size="small">
                          <InputLabel id={`localtype-${printer.id}`}>Tipo local</InputLabel>
                          <Select
                            labelId={`localtype-${printer.id}`}
                            label="Tipo local"
                            value={printer.localType || 'usb'}
                            onChange={(e) => updatePrinter(printer.id, { localType: e.target.value })}
                          >
                            <MenuItem value="usb">USB</MenuItem>
                            <MenuItem value="serial">Serial</MenuItem>
                            <MenuItem value="bluetooth">Bluetooth</MenuItem>
                          </Select>
                        </FormControl>
                        {(printer.localType || 'usb') === 'serial' && (
                          <>
                            <TextField
                              label="Porta serial"
                              value={printer.serialPort}
                              onChange={(e) => updatePrinter(printer.id, { serialPort: e.target.value })}
                              size="small"
                            />
                            <TextField
                              label="Baud rate"
                              type="number"
                              value={printer.baudRate}
                              onChange={(e) =>
                                updatePrinter(printer.id, { baudRate: Number(e.target.value) || 9600 })
                              }
                              size="small"
                            />
                          </>
                        )}
                      </Box>
                    )}

                    {/* linha 3: mídia da etiqueta (ZPL) */}
                    {printer.class === 'etiqueta' && (
                      <Box sx={{ ...fieldGridSx, mt: 1.5, alignItems: 'center' }}>
                        <TextField
                          label="DPI"
                          type="number"
                          value={printer.dpi}
                          onChange={(e) => updatePrinter(printer.id, { dpi: Number(e.target.value) || 203 })}
                          size="small"
                        />
                        <TextField
                          label="Largura (mm)"
                          type="number"
                          value={printer.labelWidthMm}
                          onChange={(e) =>
                            updatePrinter(printer.id, { labelWidthMm: Number(e.target.value) || 58 })
                          }
                          size="small"
                        />
                        <TextField
                          label="Altura (mm)"
                          type="number"
                          value={printer.labelHeightMm}
                          onChange={(e) =>
                            updatePrinter(printer.id, { labelHeightMm: Number(e.target.value) || 50 })
                          }
                          size="small"
                        />
                        <TextField
                          label="Escuridão (0–30)"
                          type="number"
                          value={printer.darkness}
                          onChange={(e) =>
                            updatePrinter(printer.id, {
                              darkness: Math.min(30, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          size="small"
                        />
                        <TextField
                          label="Desloc. X (mm)"
                          type="number"
                          inputProps={{ step: 0.5 }}
                          value={printer.offsetXMm ?? 0}
                          onChange={(e) =>
                            updatePrinter(printer.id, {
                              offsetXMm: Number(e.target.value) || 0,
                            })
                          }
                          size="small"
                          helperText="Empurra p/ direita se cortar à esquerda"
                        />
                        <TextField
                          label="Desloc. Y (mm)"
                          type="number"
                          inputProps={{ step: 0.5 }}
                          value={printer.offsetYMm ?? 0}
                          onChange={(e) =>
                            updatePrinter(printer.id, {
                              offsetYMm: Number(e.target.value) || 0,
                            })
                          }
                          size="small"
                        />
                        <FormControlLabel
                          control={
                            <Switch
                              size="small"
                              checked={printer.asciiOnly}
                              onChange={(e) => updatePrinter(printer.id, { asciiOnly: e.target.checked })}
                            />
                          }
                          label={
                            <Typography variant="body2">Sem acentos (firmwares antigos)</Typography>
                          }
                        />
                      </Box>
                    )}

                    {/* resultado do teste */}
                    {result && (
                      <Alert
                        severity={result.ok ? 'success' : 'error'}
                        sx={{ mt: 1.5, py: 0.5 }}
                      >
                        {result.ok
                          ? `Conectou em ${result.destino}`
                          : result.error ?? 'Falha ao testar a impressora.'}
                      </Alert>
                    )}
                  </Box>
                );
              })}

              {printers.length === 0 && !configQuery.isLoading && !configQuery.isError && (
                <Typography variant="body2" sx={{ color: colors.gray[500] }}>
                  Nenhuma impressora registrada.
                </Typography>
              )}
            </Box>
          </>
        )}
      </Card>

      {/* Adicionar impressora */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle
          sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}
        >
          Adicionar impressora
          <IconButton
            aria-label="fechar"
            onClick={() => setAddOpen(false)}
            size="small"
            sx={{ color: colors.gray[500], mr: -1 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 1 }}>
            <Box>
              <FieldLabel>Nome</FieldLabel>
              <TextField
                size="small"
                placeholder="Ex.: Elgin L42 Pro"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                fullWidth
              />
            </Box>
            <Box>
              <FieldLabel>Classe (o que ela imprime)</FieldLabel>
              <ToggleButtonGroup
                exclusive
                value={addClass}
                onChange={(_e, value: PrinterClass | null) => value && setAddClass(value)}
                fullWidth
              >
                <ToggleButton value="etiqueta">Etiqueta (ZPL)</ToggleButton>
                <ToggleButton value="cupom">Cupom (ESC/POS)</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            <Box>
              <FieldLabel>Conexão</FieldLabel>
              <ToggleButtonGroup
                exclusive
                value={addConnection}
                onChange={(_e, value: PrinterConnection | null) => value && setAddConnection(value)}
                fullWidth
              >
                <ToggleButton value="network">Rede (IP)</ToggleButton>
                <ToggleButton value="local">Local (USB/fila)</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            {addConnection === 'network' && (
              <Typography variant="caption" sx={{ color: colors.gray[500] }}>
                Depois de criar, informe o IP dela na lista (ex.: 10.10.10.27) e use{' '}
                <Box component="span" sx={{ fontWeight: 600 }}>
                  Testar
                </Box>
                .
              </Typography>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1.5 }}>
          <Button onClick={() => setAddOpen(false)} variant="outlined" sx={outlinedSx}>
            Cancelar
          </Button>
          <Button onClick={handleAdd} variant="contained" sx={containedSx} disabled={!addName.trim()}>
            Adicionar
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Remover Impressora"
        message={`Tem certeza que deseja remover "${deleteTarget?.name ?? ''}"?`}
        onConfirm={confirmRemove}
        onCancel={() => setDeleteTarget(null)}
      />
    </LoggedLayout>
  );
}
