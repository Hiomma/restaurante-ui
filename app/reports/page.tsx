'use client';

import { Suspense, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Box,
  Typography,
  Button,
  Chip,
  Tab,
  TextField,
  MenuItem,
  InputAdornment,
  CircularProgress,
  Checkbox,
  FormControlLabel,
} from '@mui/material';
import BarChartIcon from '@mui/icons-material/BarChart';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import InventoryIcon from '@mui/icons-material/Inventory';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import FilterListIcon from '@mui/icons-material/FilterList';
import SearchIcon from '@mui/icons-material/Search';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';
import DownloadIcon from '@mui/icons-material/Download';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ScaleIcon from '@mui/icons-material/Scale';
import PercentIcon from '@mui/icons-material/Percent';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import {
  formatKg,
  formatDate,
  formatPercent,
  formatQuantity,
  formatUnitTotal,
  unitSuffix,
  downloadCsv,
  printReport,
  movementTypeView,
  stripBatchCodes,
} from '@/lib/utils';
import {
  useProducts,
  useStockItems,
  useStockMovements,
  usePortionings,
  useMovementDestinations,
} from '@/lib/queries';
import type { Product, StockItem, StockMovement, Portioning, PortioningOutput } from '@/types';
import LoggedLayout from '../components/LoggedLayout/LoggedLayout';
import BrDateField from '../components/BrDateField/BrDateField';
import ResponsiveTable from '../components/ResponsiveTable/ResponsiveTable';
import type { ResponsiveTableColumn } from '../components/ResponsiveTable/ResponsiveTable';
import ResponsiveTabs from '../components/ResponsiveTabs/ResponsiveTabs';
import { colors } from '@/lib/design-system';

const cardSx = {
  bgcolor: colors.common.white,
  borderRadius: 2,
  border: `1px solid ${colors.border.subtle}`,
} as const;

const toolbarSx = {
  ...cardSx,
  display: 'flex',
  alignItems: 'center',
  gap: 1.5,
  flexWrap: 'wrap',
  p: 1.5,
  mb: 2,
} as const;

const thSx = {
  bgcolor: colors.surface.sunken,
  fontWeight: 700,
  whiteSpace: 'nowrap',
} as const;

const rowRedSx = { bgcolor: colors.status.dangerBg } as const;

const kpiGrid4 = {
  display: 'grid',
  gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', xl: 'repeat(4, 1fr)' },
  gap: 2,
  mb: 2,
} as const;

const chipTones = {
  green: { bgcolor: colors.status.successTint, color: colors.status.success },
  red: { bgcolor: colors.status.dangerTint, color: colors.status.danger },
  amber: { bgcolor: colors.status.warningTint, color: colors.status.warning },
  gray: { bgcolor: colors.status.neutralTint, color: colors.status.neutral },
  blue: { bgcolor: colors.brand.navyTint, color: colors.brand.navyDark },
} as const;

type ChipTone = keyof typeof chipTones;

type BuyStatus = 'comprar' | 'sem' | 'ok';

type ProductAgg = {
  product: Product;
  weight: number;
  rawCount: number;
  portionedCount: number;
  count: number;
};

/** Agregado de perdas/ganhos de uma matéria-prima no relatório de Perdas. */
type LossAgg = {
  loss: number;
  /** Soma de `gainGrams` (rendimento acima do peso bruto). */
  gain: number;
  raw: number;
  count: number;
};

const REPORT_TAB_NAMES = [
  'Perdas',
  'Compras',
  'Recebimento',
  'Movimentações',
  'Produção',
];

/** Destinos fixos de movimentação (mesmos valores do cadastro). */
const FIXED_MOVE_DESTINATIONS = ['Salão', 'Bar', 'Cozinha'];

/** Destinos fixos de baixa (writeoff). */
const FIXED_WRITEOFF_DESTINATIONS = ['Perda', 'Não encontrado'];

/**
 * Colunas de BAIXA do Relatório de Produção e Baixas: UM GRUPO de 3
 * colunas (Peso · Qtd. Etiquetas · %) por opção de baixa marcada na linha
 * "Baixas:" — cada destino marcado aparece separado, mesmo com várias
 * opções marcadas. As demais colunas são fixas: Data, Produto, Fornecedor,
 * Lote do Produto, Lote de Origem, Peso Total Produzido, Total de Etiquetas
 * Produzidas e estoque atual. Sem nenhuma opção marcada, os grupos somem e
 * um aviso ocupa o lugar (nenhum dado de baixa aparece sem seleção).
 */

/**
 * Linha do Relatório de Produção e Baixas: UM produto porcionado (saída de
 * um porcionamento) por linha — saídas nunca são mais juntadas por vírgula.
 */
interface ProductionReportRow {
  key: string;
  /** Id do produto de SAÍDA, para o filtro de produto. */
  productId: string;
  data: string;
  produto: string;
  fornecedor: string;
  lote: string;
  loteOrigem: string;
  /** Soma do peso de todas as etiquetas produzidas (sairam do estoque ou não). */
  pesoProduzido: number;
  etiquetasProduzidas: number;
  pesoEstoque: number;
  qtdEstoque: number;
  /**
   * Baixas do período POR DESTINO (chave canônica de `writeoffKey`), só
   * para os destinos que passam no filtro da linha "Baixas:". Cada destino
   * marcado vira um grupo de colunas próprio (Peso · Qtd. Etiquetas · %).
   */
  writeoffs: Record<string, { peso: number; qtd: number }>;
  /** Vendas do período (movimentações para Salão/Bar/Cozinha). */
  vendaPeso: number;
  vendaQtd: number;
  /** Unidade do produto de SAÍDA no cadastro (kg | l). */
  unit?: 'kg' | 'l';
}

/** Abre a aba correspondente ao parâmetro `?tab=` da URL. */
const REPORT_TABS_BY_PARAM: Record<string, number> = {
  perdas: 0,
  compras: 1,
  recebimento: 2,
  movimentacoes: 3,
  producao: 4,
};

const comprasStatusOptions = [
  { value: '', label: 'Todos os status' },
  { value: 'comprar', label: 'Comprar' },
  { value: 'ok', label: 'OK' },
  { value: 'sem', label: 'Sem mínimo' },
];

const prodStatusOptions = [
  { value: '', label: 'Todos os status' },
  { value: 'below', label: 'Abaixo do mínimo' },
  { value: 'ok', label: 'OK' },
  { value: 'sem', label: 'Sem mínimo' },
];

const movTypeOptions = [
  { value: '', label: 'Todos os tipos' },
  { value: 'entry', label: 'Entrada' },
  { value: 'exit', label: 'Saída' },
  { value: 'move', label: 'Movimentação' },
];

const recvStatusLabel: Record<StockItem['status'], string> = {
  in_stock: 'Em estoque',
  used: 'utilizado',
  discarded: 'descartado',
  expired: 'vencido',
};

const fmtG = (grams: number, unit?: 'kg' | 'l') =>
  `${new Intl.NumberFormat('pt-BR').format(Math.round(grams))}${unit === 'l' ? 'ml' : 'g'}`;

/** Remove acentos e padroniza para minúsculas (busca sem depender de acentos). */
const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/**
 * Nome exibido no relatório de Perdas: a MATÉRIA-PRIMA que foi porcionada
 * (`rawProduct`). `product` aponta para o produto final quando há outputs.
 */
function perdasProductName(pt: Portioning): string {
  return pt.rawProduct?.productName ?? pt.product.productName;
}

/** Chave de agrupamento do relatório de Perdas (matéria-prima). */
function perdasProductKey(pt: Portioning): string {
  return pt.rawProduct?.productId ?? pt.product.productId;
}

/**
 * Lote de ORIGEM da matéria-prima escaneada no porcionamento (`rawLote`).
 */
function perdasRawLote(pt: Portioning): string {
  return pt.rawLote ?? '';
}

/**
 * Janela da média móvel usada no cálculo de produção: 3–5 porcionamentos
 * (usa até 5; com menos registros, usa os que existirem).
 */
const MOVING_AVG_WINDOW = 5;

/**
 * Saídas de um porcionamento — registros novos têm `outputs` (um produto
 * por linha, cada um com seu peso de porção); legado sem `outputs` usa o
 * produto único do registro.
 */
function portioningOutputs(pt: Portioning): PortioningOutput[] {
  if (pt.outputs && pt.outputs.length > 0) return pt.outputs;
  return [
    {
      productId: pt.product.productId,
      productName: pt.product.productName,
      portionsCount: pt.portionsCount,
      portionWeightGrams: pt.portionWeightGrams,
    },
  ];
}

/**
 * Destino de uma movimentação, restrito aos valores CADASTRADOS
 * (fixos + baixas + destinos custom). `m.destination` cadastrado é usado
 * direto; senão tenta derivar do motivo legado ("Mover — Salão",
 * "Baixar — Bar" — aceitando —, – e -) desde que o derivado também esteja
 * cadastrado; caso contrário, '—'.
 */
function movementDestination(
  m: StockMovement,
  registered: Map<string, string>,
): string {
  const lookup = (value: string): string | undefined =>
    registered.get(normalizeText(value).replace(/\s+/g, ' ').trim());

  const dest = (m.destination ?? '').trim();
  if (dest) {
    const hit = lookup(dest);
    if (hit) return hit;
  }
  const match = stripBatchCodes(m.reason).match(/^\s*\S+\s*[—–-]\s*(.+)$/);
  if (match) {
    const hit = lookup(match[1]);
    if (hit) return hit;
  }
  return '—';
}

function buyStatusOf(product: Product, weight: number): BuyStatus {
  if (!product.minQuantity) return 'sem';
  return weight < product.minQuantity ? 'comprar' : 'ok';
}

function recvStatusChip(status: StockItem['status']) {
  const tone: ChipTone =
    status === 'in_stock' ? 'green' : status === 'used' ? 'gray' : 'red';
  return <ToneChip label={recvStatusLabel[status]} tone={tone} />;
}

function ToneChip({ label, tone }: { label: string; tone: ChipTone }) {
  return (
    <Chip
      label={label}
      size="small"
      sx={{ ...chipTones[tone], fontWeight: 600, borderRadius: 1 }}
    />
  );
}

function SolidRedChip({
  label,
  withWarning = false,
}: {
  label: string;
  withWarning?: boolean;
}) {
  return (
    <Chip
      label={label}
      size="small"
      icon={withWarning ? <WarningAmberIcon /> : undefined}
      sx={{
        bgcolor: colors.status.dangerStrong,
        color: colors.common.white,
        fontWeight: 600,
        borderRadius: 1,
        '& .MuiChip-icon': { color: colors.common.white },
      }}
    />
  );
}

function KpiCard({
  label,
  value,
  caption,
  icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: string | number;
  caption?: string;
  icon: ReactNode;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <Box sx={{ ...cardSx, p: 2, display: 'flex', alignItems: 'center', gap: 1.75 }}>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" color="text.secondary" noWrap>
          {label}
        </Typography>
        <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.25 }}>
          {value}
        </Typography>
        {caption && (
          <Typography variant="caption" color="text.secondary">
            {caption}
          </Typography>
        )}
      </Box>
      <Box
        sx={{
          width: 44,
          height: 44,
          borderRadius: 1.5,
          bgcolor: iconBg,
          color: iconColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </Box>
    </Box>
  );
}

function ExportButtons({
  onExcel,
  onPdf,
}: {
  onExcel: () => void;
  onPdf?: () => void;
}) {
  const neutralSx = {
    color: colors.status.neutral,
    borderColor: colors.border.input,
    textTransform: 'none',
    borderRadius: 1.5,
    '&:hover': { borderColor: colors.status.neutral, bgcolor: colors.status.neutralTint, color: colors.gray[900] },
  } as const;
  return (
    <Box sx={{ display: 'flex', gap: 1 }} className="no-print">
      <Button
        variant="outlined"
        size="small"
        startIcon={<DownloadIcon fontSize="small" />}
        onClick={onExcel}
        sx={neutralSx}
      >
        Excel
      </Button>
      {onPdf && (
        <Button
          variant="outlined"
          size="small"
          startIcon={<PictureAsPdfIcon fontSize="small" />}
          onClick={onPdf}
          sx={neutralSx}
        >
          PDF
        </Button>
      )}
    </Box>
  );
}

function WeightPair({
  grams,
  tone = 'default',
  unit,
}: {
  grams?: number | null;
  tone?: 'default' | 'amber';
  /** Unidade do produto (kg | l) — em litro mostra ml/L. */
  unit?: 'kg' | 'l';
}) {
  if (grams === undefined || grams === null) {
    return <Typography color="text.secondary">—</Typography>;
  }
  return (
    <Typography component="span" variant="body2" sx={{ whiteSpace: 'nowrap' }}>
      <Box
        component="span"
        sx={{ fontWeight: 700, color: tone === 'amber' ? colors.status.warning : 'inherit' }}
      >
        {grams}
        {unitSuffix(unit)}
      </Box>
      <Box component="span" sx={{ color: 'text.secondary', ml: 0.5 }}>
        ({formatUnitTotal(grams, unit)})
      </Box>
    </Typography>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <TextField
      size="small"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={{ width: { xs: '100%', sm: 'auto' }, minWidth: { xs: 0, sm: 250 } }}
      InputProps={{
        startAdornment: (
          <InputAdornment position="start">
            <SearchIcon fontSize="small" />
          </InputAdornment>
        ),
      }}
    />
  );
}

function SelectFilter({
  value,
  onChange,
  options,
  minWidth = 170,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  minWidth?: number;
}) {
  return (
    <TextField
      select
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={{ width: { xs: '100%', sm: 'auto' }, minWidth: { xs: 0, sm: minWidth } }}
      SelectProps={{
        displayEmpty: true,
        renderValue: (v) => options.find((o) => o.value === v)?.label ?? '',
      }}
    >
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

function DateRangeField({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        flexWrap: 'wrap',
        minWidth: 0,
      }}
    >
      <CalendarTodayIcon sx={{ color: colors.brand.navy, fontSize: 18, flexShrink: 0 }} />
      <Box
        sx={{
          minWidth: 0,
          flex: { xs: '1 1 120px', sm: '0 1 auto' },
          '& .MuiTextField-root': { width: { xs: '100%', sm: 'auto' } },
        }}
      >
        <BrDateField
          value={from}
          onChange={onFrom}
          fullWidth={false}
        />
      </Box>
      <Typography variant="body2" color="text.secondary">
        até
      </Typography>
      <Box
        sx={{
          minWidth: 0,
          flex: { xs: '1 1 120px', sm: '0 1 auto' },
          '& .MuiTextField-root': { width: { xs: '100%', sm: 'auto' } },
        }}
      >
        <BrDateField
          value={to}
          onChange={onTo}
          fullWidth={false}
        />
      </Box>
    </Box>
  );
}

export default function ReportsPage() {
  // `useSearchParams()` em componente de página exige <Suspense> (Next 16).
  return (
    <Suspense
      fallback={
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      }
    >
      <ReportsContent />
    </Suspense>
  );
}

function ReportsContent() {
  const searchParams = useSearchParams();
  // Abre a aba indicada por `?tab=` na montagem (ex.: /reports?tab=compras).
  const [tab, setTab] = useState(
    () => REPORT_TABS_BY_PARAM[(searchParams.get('tab') ?? '').trim().toLowerCase()] ?? 0,
  );

  const { data: products = [], isLoading: lp } = useProducts();
  const { data: stockItems = [], isLoading: li } = useStockItems();
  const { data: movements = [], isLoading: lm } = useStockMovements();
  const { data: portionings = [], isLoading: lt } = usePortionings();
  const { data: customDestinations = [] } = useMovementDestinations();

  // Destinos aceitos na coluna "Destino": fixos + baixas + cadastrados (custom).
  const registeredDestinations = new Map<string, string>();
  for (const name of [
    ...FIXED_MOVE_DESTINATIONS,
    ...FIXED_WRITEOFF_DESTINATIONS,
    ...customDestinations.map((d) => d.name),
  ]) {
    const clean = name.trim();
    if (clean) {
      registeredDestinations.set(normalizeText(clean).replace(/\s+/g, ' '), clean);
    }
  }

  const [perdasGroup, setPerdasGroup] = useState('');
  /** Busca única da aba Perdas: por NOME do produto OU número de lote. */
  const [perdasSearch, setPerdasSearch] = useState('');
  const [perdasSupplier, setPerdasSupplier] = useState('');
  const [perdasFrom, setPerdasFrom] = useState('');
  const [perdasTo, setPerdasTo] = useState('');

  // ===== Relatório de Produção e Baixas (aba Perdas) =====
  const [relGroup, setRelGroup] = useState('');
  const [relProduct, setRelProduct] = useState('');
  const [relSupplier, setRelSupplier] = useState('');
  const [relFrom, setRelFrom] = useState('');
  const [relTo, setRelTo] = useState('');
  /**
   * "Todas as opções" de baixa: marcada → sem filtro por destino (todas
   * aparecem marcadas). DESMARCAR "Todas" desmarca também todas as
   * individuais (zero opções → sem colunas de baixa, com aviso). Clicar
   * numa caixa individual com "Todas" marcada desmarca "todas" e exclui só
   * o destino clicado (ver `toggleRelWriteoff`).
   */
  const [relAllWriteoffs, setRelAllWriteoffs] = useState(true);
  /** Destinos de baixa (Cadastros → Destinos) marcados para filtrar. */
  const [relWriteoffs, setRelWriteoffs] = useState<string[]>([]);

  const [comprasSearch, setComprasSearch] = useState('');
  const [comprasGroup, setComprasGroup] = useState('');
  const [comprasStatus, setComprasStatus] = useState('');

  const [recvSearch, setRecvSearch] = useState('');
  const [recvFrom, setRecvFrom] = useState('');
  const [recvTo, setRecvTo] = useState('');

  const [movSearch, setMovSearch] = useState('');
  const [movLote, setMovLote] = useState('');
  const [movType, setMovType] = useState('');
  const [movDest, setMovDest] = useState('');
  const [movMotivo, setMovMotivo] = useState('');
  const [movFrom, setMovFrom] = useState('');
  const [movTo, setMovTo] = useState('');

  const [prodSearch, setProdSearch] = useState('');
  const [prodGroup, setProdGroup] = useState('');
  const [prodStatus, setProdStatus] = useState('');

  const productMap = new Map(products.map((p) => [p._id, p]));
  const groups = Array.from(new Set(products.map((p) => p.group))).sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
  const groupOptions = [
    { value: '', label: 'Todos os grupos' },
    ...groups.map((g) => ({ value: g, label: g })),
  ];

  // Opções dos filtros de Perdas: fornecedores presentes nos dados.
  const perdasSupplierOptions = [
    { value: '', label: 'Todos os fornecedores' },
    ...Array.from(
      new Set(portionings.map((pt) => (pt.supplier ?? '').trim()).filter(Boolean)),
    )
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .map((s) => ({ value: s, label: s })),
  ];

  const movDestOptions = [
    { value: '', label: 'Todos os destinos' },
    ...Array.from(new Set(movements.map((m) => movementDestination(m, registeredDestinations))))
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .map((d) => ({ value: d, label: d })),
  ];

  const inStockItems = stockItems.filter((i) => i.status === 'in_stock');
  const portionedInStock = inStockItems.filter((i) => i.type === 'portioned');

  const aggs: ProductAgg[] = products.map((product) => {
    const items = stockItems.filter(
      (i) => i.product.productId === product._id && i.status === 'in_stock',
    );
    let weight = 0;
    let rawCount = 0;
    let portionedCount = 0;
    for (const item of items) {
      weight += item.weightGrams;
      if (item.type === 'raw') rawCount += 1;
      else portionedCount += 1;
    }
    return { product, weight, rawCount, portionedCount, count: items.length };
  });

  /**
   * Estatísticas por produto de SAÍDA (`outputs`): porcionamento mais
   * recente em que apareceu (p/ % de perda), PESO MÉDIO REAL da porção e
   * matéria-prima de origem. O peso é a média móvel das últimas ocorrências
   * DESSE produto — nunca `pt.portionWeightGrams`, que junta tiras + iscas
   * numa média mista (ex.: 210g) e distorce o cálculo de produção.
   */
  const outputStats = new Map<
    string,
    { latest: Portioning; weights: number[]; rawProductId: string }
  >();
  // A API ordena por data desc; garante aqui para a média móvel usar as
  // últimas ocorrências primeiro.
  const portioningsDesc = [...portionings].sort((a, b) => b.date.localeCompare(a.date));
  for (const pt of portioningsDesc) {
    const rawProductId = pt.rawProduct?.productId ?? pt.product.productId;
    for (const o of portioningOutputs(pt)) {
      const weight = o.portionWeightGrams ?? pt.portionWeightGrams;
      const cur = outputStats.get(o.productId);
      if (!cur) {
        outputStats.set(o.productId, {
          latest: pt,
          weights: weight > 0 ? [weight] : [],
          rawProductId,
        });
      } else if (cur.weights.length < MOVING_AVG_WINDOW && weight > 0) {
        cur.weights.push(weight);
      }
    }
  }

  // Separa os itens por categoria do cadastro do produto:
  // "Materia Prima" (ou sem categoria cadastrada) entra em Compras;
  // "Porcionado" entra em Produção. Produtos antigos sem categoria
  // continuam aparecendo nas duas abas, como antes.
  const isPurchaseProduct = (p: Product) => p.category !== 'Porcionado';
  const isProductionProduct = (p: Product) => p.category === 'Porcionado' || !p.category;

  // Busca da aba Perdas por produto OU lote (gerado no porcionamento ou de
  // origem da matéria-prima) — um único campo de pesquisa para as duas.
  const perdasQuery = normalizeText(perdasSearch.trim());
  const matchesPerdasSearch = (pt: Portioning): boolean => {
    if (!perdasQuery) return true;
    const names = [
      perdasProductName(pt),
      pt.product.productName,
      ...(pt.outputs ?? []).map((o) => o.productName),
    ];
    if (names.some((n) => normalizeText(n).includes(perdasQuery))) return true;
    if (normalizeText(pt.lote ?? '').includes(perdasQuery)) return true;
    if (normalizeText(pt.rawLote ?? '').includes(perdasQuery)) return true;
    return false;
  };

  const filteredPerdas = portionings.filter((pt) => {
    if (perdasGroup) {
      const group = productMap.get(pt.product.productId)?.group ?? '';
      if (group !== perdasGroup) return false;
    }
    if (!matchesPerdasSearch(pt)) return false;
    if (perdasSupplier && (pt.supplier ?? '').trim() !== perdasSupplier) return false;
    if (perdasFrom && perdasTo) {
      const d = pt.date.slice(0, 10);
      if (d < perdasFrom || d > perdasTo) return false;
    }
    return true;
  });

  let rawSum = 0;
  let cleanSum = 0;
  let lossSum = 0;
  for (const pt of filteredPerdas) {
    rawSum += pt.rawWeightGrams;
    cleanSum += pt.cleanWeightGrams;
    lossSum += pt.lossGrams;
  }
  const generalLossPct = rawSum > 0 ? (lossSum / rawSum) * 100 : 0;

  // Agrupa pela MATÉRIA-PRIMA (rawProduct): é dela que vêm as perdas na limpeza.
  // Registros novos gravam em `rawProduct` o produto REAL escaneado (matéria-
  // prima). Registros antigos gravavam ali o produto de SAÍDA ('Porcionado') e
  // o filtro de categoria descartava TODO o registro — por isso o relatório
  // "Rendimento" não retornava nada. Agora nenhum registro é descartado: na
  // dúvida (produto legado sem cadastro correspondente), ele entra.

  const productLossMap = new Map<string, LossAgg & { name: string }>();
  for (const pt of filteredPerdas) {
    const key = perdasProductKey(pt);
    const curP = productLossMap.get(key) ?? {
      name: perdasProductName(pt),
      loss: 0,
      gain: 0,
      raw: 0,
      count: 0,
    };
    curP.loss += pt.lossGrams;
    curP.gain += pt.gainGrams ?? 0;
    curP.raw += pt.rawWeightGrams;
    curP.count += 1;
    productLossMap.set(key, curP);
  }

  const productLossRows = Array.from(productLossMap.entries())
    .map(([productId, v]) => ({
      productId,
      name: v.name,
      loss: v.loss,
      gain: v.gain,
      raw: v.raw,
      count: v.count,
      // Rendimento líquido (ganhos − perdas) e seu % do peso bruto:
      // positivo = ganho, negativo = perda — é ele que aparece nas colunas
      // "Rendimento" / "% Rendimento" (as colunas Perda/Ganho separadas
      // saíram do relatório).
      rend: v.gain - v.loss,
      rendPct: v.raw > 0 ? ((v.gain - v.loss) / v.raw) * 100 : 0,
      // Unidade da matéria-prima no cadastro (kg | l).
      unit: productMap.get(productId)?.unit,
    }))
    .sort((a, b) => a.rend - b.rend);

  // `unit` acompanha a matéria-prima para exibir os pesos na unidade
  // cadastrada do produto (kg | l) — a base continua em gramas.
  const perdasHistory = [...filteredPerdas]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((p) => ({ ...p, unit: productMap.get(perdasProductKey(p))?.unit }));

  // ===== Relatório de Produção e Baixas (migrado da aba Histórico) =====

  // Opções dos filtros: grupos vêm do cadastro de produtos; produtos = TODOS
  // cadastrados como "Porcionado" (antes só os presentes nos porcionamentos);
  // fornecedores vêm dos porcionamentos (mesma lista de Perdas).
  const relGroupOptions = groupOptions;
  const relProductOptions = [
    { value: '', label: 'Todos os produtos' },
    ...products
      .filter((p) => p.category === 'Porcionado')
      .map((p) => ({ value: p._id, label: p.name }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
  ];
  const relSupplierOptions = perdasSupplierOptions;

  /** Destinos de baixa registrados (Cadastros → Destinos) — checkboxes. */
  const writeoffFilterOptions = Array.from(
    new Set([
      ...FIXED_WRITEOFF_DESTINATIONS,
      ...customDestinations
        .filter((d) => d.active && d.type === 'writeoff')
        .map((d) => d.name),
    ]),
  );

  /** Destinos de venda (Salão/Bar/Cozinha + cadastrados tipo "mover"). */
  const moveDestSet = new Set(
    [
      ...FIXED_MOVE_DESTINATIONS,
      ...customDestinations
        .filter((d) => d.active && (d.type ?? 'move') === 'move')
        .map((d) => d.name),
    ].map(normalizeText),
  );

  /**
   * Chave canônica de um nome de destino: minúsculas, sem acentos e com
   * espaços colapsados. MESMA função para montar o conjunto e para buscar —
   * antes os dois lados normalizavam diferente (um sem colapsar espaços) e
   * nomes com espaço duplo/sobrando nunca casavam, filtrando tudo para zero.
   */
  const writeoffKey = (name: string) =>
    normalizeText(name).replace(/\s+/g, ' ').trim();

  /** Todos os destinos de baixa (fixos + cadastrados). */
  const writeoffDestSet = new Set(writeoffFilterOptions.map(writeoffKey));

  /**
   * Destinos de baixa aceitos: `null` = "Todas as opções" marcada (sem
   * filtro); caso contrário, apenas os checkboxes marcados.
   */
  const selectedWriteoffs = relAllWriteoffs
    ? null
    : new Set(relWriteoffs.map(writeoffKey));

  const inWriteoffFilter = (dest: string): boolean => {
    const key = writeoffKey(dest);
    if (!writeoffDestSet.has(key)) return false;
    return selectedWriteoffs === null || selectedWriteoffs.has(key);
  };

  /**
   * Destinos de baixa SELECIONADOS, na ordem do cadastro: é deles que
   * saem os grupos de colunas (Peso · Qtd. Etiquetas · %). Com "Todas"
   * marcada = todos; sem nenhuma opção marcada = vazio (sem grupos).
   */
  const selectedWriteoffOptions = relAllWriteoffs
    ? writeoffFilterOptions
    : writeoffFilterOptions.filter((name) => relWriteoffs.includes(name));

  // Mesmos filtros da aba Perdas (grupo, fornecedor, período) sobre a DATA
  // do porcionamento; o filtro de produto é aplicado por linha (saída).
  const filteredReportPortionings = portionings.filter((pt) => {
    if (relGroup && (productMap.get(pt.product.productId)?.group ?? '') !== relGroup) {
      return false;
    }
    if (relSupplier && (pt.supplier ?? '').trim() !== relSupplier) return false;
    const d = pt.date.slice(0, 10);
    if (relFrom && d < relFrom) return false;
    if (relTo && d > relTo) return false;
    return true;
  });

  const movementInRange = (m: StockMovement): boolean => {
    const d = m.date.slice(0, 10);
    if (relFrom && d < relFrom) return false;
    if (relTo && d > relTo) return false;
    return true;
  };

  const productIdsOf = (pt: Portioning): Set<string> =>
    new Set(
      pt.outputs && pt.outputs.length > 0
        ? pt.outputs.map((o) => o.productId)
        : [pt.product.productId],
    );

  /**
   * Itens PORCIONADOS gerados por um porcionamento: `batchId` (registros
   * novos), senão o lote + produtos gerados, senão a data do porcionamento
   * (registros antigos, sem vínculo).
   */
  const itemsOfBatch = (pt: Portioning): StockItem[] => {
    const portioned = stockItems.filter((i) => i.type === 'portioned');
    if (pt.batchId) return portioned.filter((i) => i.batchId === pt.batchId);
    const productIds = productIdsOf(pt);
    if (pt.lote) {
      return portioned.filter(
        (i) => i.lote === pt.lote && productIds.has(i.product.productId),
      );
    }
    const d = pt.date.slice(0, 10);
    return portioned.filter(
      (i) =>
        productIds.has(i.product.productId) &&
        (i.manipulationDate || '').slice(0, 10) === d,
    );
  };

  /**
   * Lote de ORIGEM da matéria-prima: `rawLote` do porcionamento; para
   * registros antigos sem o campo, recupera o lote da etiqueta BRUTA do
   * mesmo lote interno (as etiquetas escaneadas recebem o `batchId`).
   */
  const originLoteOf = (pt: Portioning): string => {
    if (pt.rawLote) return pt.rawLote;
    if (!pt.batchId) return '—';
    const raw = stockItems.find(
      (i) => i.type === 'raw' && i.batchId === pt.batchId && i.lote,
    );
    return raw?.lote || '—';
  };

  /** Porcionamento dono de uma movimentação (por lote; senão o mais recente). */
  const batchOfMovement = (m: StockMovement): Portioning | null => {
    const candidates = filteredReportPortionings.filter((pt) =>
      productIdsOf(pt).has(m.product.productId),
    );
    if (candidates.length === 0) return null;
    if (m.lote) {
      const byLote = candidates.find((pt) => (pt.lote ?? '') === m.lote);
      if (byLote) return byLote;
    }
    // Fallback p/ movimentações antigas sem lote: lote mais recente do
    // produto anterior à movimentação. Se NENHUM for anterior (dado
    // antigo com datas invertidas), fica com o mais recente mesmo —
    // descartar a movimentação faria a baixa sumir do relatório.
    return (
      candidates
        .filter((pt) => pt.date.slice(0, 10) <= m.date.slice(0, 10))
        .sort((a, b) => b.date.localeCompare(a.date))[0] ??
      [...candidates].sort((a, b) => b.date.localeCompare(a.date))[0] ??
      null
    );
  };

  /** Vendas/baixas por `${porcionamento}-${produto de saída}` no período. */
  const extrasByKey = new Map<
    string,
    {
      vendaPeso: number;
      vendaQtd: number;
      /** Baixas POR DESTINO (chave canônica) — uma coluna por destino. */
      writeoffs: Record<string, { peso: number; qtd: number }>;
    }
  >();
  for (const m of movements) {
    if (m.itemType !== 'portioned') continue;
    if (m.movementType !== 'move' && m.movementType !== 'exit') continue;
    if (!movementInRange(m)) continue;
    const dest = movementDestination(m, registeredDestinations);
    const isVenda = m.movementType === 'move' && moveDestSet.has(normalizeText(dest));
    const isPerda = m.movementType === 'exit' && inWriteoffFilter(dest);
    if (!isVenda && !isPerda) continue;
    const pt = batchOfMovement(m);
    if (!pt) continue;
    const key = `${pt._id}-${m.product.productId}`;
    const cur =
      extrasByKey.get(key) ?? { vendaPeso: 0, vendaQtd: 0, writeoffs: {} };
    if (isVenda) {
      cur.vendaPeso += m.weightGrams ?? 0;
      cur.vendaQtd += m.quantity;
    } else {
      const destKey = writeoffKey(dest);
      const w = cur.writeoffs[destKey] ?? { peso: 0, qtd: 0 };
      w.peso += m.weightGrams ?? 0;
      w.qtd += m.quantity;
      cur.writeoffs[destKey] = w;
    }
    extrasByKey.set(key, cur);
  }

  // Uma linha por PRODUTO PORCIONADO gerado (saídas nunca juntadas por vírgula).
  const productionReportRows: ProductionReportRow[] = filteredReportPortionings
    .flatMap((pt) => {
      const batchItems = itemsOfBatch(pt);
      const outputs: {
        productId: string;
        productName: string;
        portionsCount?: number;
        portionWeightGrams?: number;
      }[] =
        pt.outputs && pt.outputs.length > 0
          ? pt.outputs
          : [
              {
                productId: pt.product.productId,
                productName: pt.product.productName,
                portionsCount: pt.portionsCount,
                portionWeightGrams: pt.portionWeightGrams,
              },
            ];
      const loteOrigem = originLoteOf(pt);
      return outputs.map((o) => {
        const labels = batchItems.filter((i) => i.product.productId === o.productId);
        const inStock = labels.filter((i) => i.status === 'in_stock');
        const declared = o.portionsCount ?? 0;
        const declaredWeight = declared * (o.portionWeightGrams ?? 0);
        // Produção é FIXA: vem do que o porcionamento declarou (qtd × peso
        // da porção). Baixa total EXCLUI a etiqueta (tombstone) e baixa
        // parcial reduz o peso dela — por isso as colunas de estoque
        // acompanham o estado atual, mas o produzido NUNCA diminui
        // (produzi 77, baixei 7 → produzido 77, estoque 70).
        // Registro muito antigo sem produção declarada cai para as
        // etiquetas vivas.
        const etiquetasProduzidas = declared > 0 ? declared : labels.length;
        const pesoProduzido =
          declared > 0 && declaredWeight > 0
            ? declaredWeight
            : labels.reduce((s, i) => s + i.weightGrams, 0);
        const extras =
          extrasByKey.get(`${pt._id}-${o.productId}`) ??
          { vendaPeso: 0, vendaQtd: 0, writeoffs: {} };
        return {
          key: `${pt._id}-${o.productId}`,
          productId: o.productId,
          data: pt.date,
          produto: o.productName,
          fornecedor: pt.supplier || '—',
          lote: pt.lote || '—',
          loteOrigem,
          unit: productMap.get(o.productId)?.unit,
          pesoProduzido,
          etiquetasProduzidas,
          pesoEstoque: inStock.reduce((s, i) => s + i.weightGrams, 0),
          qtdEstoque: inStock.length,
          vendaPeso: extras.vendaPeso,
          vendaQtd: extras.vendaQtd,
          writeoffs: extras.writeoffs,
        };
      });
    })
    .filter((r) => !relProduct || r.productId === relProduct)
    .sort((a, b) => b.data.localeCompare(a.data));

  // Totais gerais (rodapé).
  const totalPesoProduzido = productionReportRows.reduce((s, r) => s + r.pesoProduzido, 0);
  const totalEtiquetasProduzidas = productionReportRows.reduce(
    (s, r) => s + r.etiquetasProduzidas,
    0,
  );
  const totalPesoEstoque = productionReportRows.reduce((s, r) => s + r.pesoEstoque, 0);
  const totalQtdEstoque = productionReportRows.reduce((s, r) => s + r.qtdEstoque, 0);
  const totalVendaPeso = productionReportRows.reduce((s, r) => s + r.vendaPeso, 0);
  const totalVendaQtd = productionReportRows.reduce((s, r) => s + r.vendaQtd, 0);
  /** Totais de baixa POR DESTINO — alimentam a linha de totais por coluna. */
  const writeoffTotals = new Map<string, { peso: number; qtd: number }>();
  for (const r of productionReportRows) {
    for (const [destKey, v] of Object.entries(r.writeoffs)) {
      const t = writeoffTotals.get(destKey) ?? { peso: 0, qtd: 0 };
      t.peso += v.peso;
      t.qtd += v.qtd;
      writeoffTotals.set(destKey, t);
    }
  }

  /**
   * Caixa de destino de baixa. Com "Todas as opções" marcada as caixas
   * individuais aparecem marcadas — clicar num delas SAI do modo "todas"
   * mantendo todos os outros destinos marcados (só aquele é excluído do
   * filtro). Sem "todas", alterna normalmente; marcar todos os destinos
   * volta para "Todas as opções".
   */
  const toggleRelWriteoff = (name: string) => {
    if (relAllWriteoffs) {
      setRelAllWriteoffs(false);
      setRelWriteoffs(writeoffFilterOptions.filter((n) => n !== name));
      return;
    }
    const next = relWriteoffs.includes(name)
      ? relWriteoffs.filter((n) => n !== name)
      : [...relWriteoffs, name];
    if (next.length === writeoffFilterOptions.length) {
      setRelAllWriteoffs(true);
      setRelWriteoffs([]);
      return;
    }
    setRelWriteoffs(next);
  };

  /** Exporta o relatório filtrado para Excel (CSV separado por ";"). */
  const exportProducaoBaixas = () => {
    const wfKeys = selectedWriteoffOptions.map(writeoffKey);
    const headers = [
      'Data',
      'Produto',
      'Fornecedor',
      'Lote do Produto',
      'Lote de Origem',
      'Peso Total Produzido (g)',
      'Total de Etiquetas Produzidas',
      'Peso em Estoque (g)',
      'Etiquetas em Estoque',
      // Um grupo de 3 colunas POR destino de baixa marcado (Peso · Qtd · %).
      ...selectedWriteoffOptions.flatMap((name) => [
        `${name} — Peso (g)`,
        `${name} — Qtd. Etiquetas`,
        `${name} — %`,
      ]),
    ];
    const rowsOut = productionReportRows.map((r) => {
      const cells: (string | number)[] = [
        formatDate(r.data),
        r.produto,
        r.fornecedor,
        r.lote === '—' ? '' : r.lote,
        r.loteOrigem === '—' ? '' : r.loteOrigem,
        r.pesoProduzido,
        r.etiquetasProduzidas,
        r.pesoEstoque,
        r.qtdEstoque,
        ...wfKeys.flatMap((k) => {
          const v = r.writeoffs[k] ?? { peso: 0, qtd: 0 };
          return [
            v.peso,
            v.qtd,
            (r.pesoProduzido > 0 ? (v.peso / r.pesoProduzido) * 100 : 0).toFixed(1),
          ];
        }),
      ];
      return cells;
    });
    // Linha de totais por coluna (espelha a linha de totais da tabela).
    rowsOut.push([
      '',
      'Total',
      '',
      '',
      '',
      totalPesoProduzido,
      totalEtiquetasProduzidas,
      totalPesoEstoque,
      totalQtdEstoque,
      ...wfKeys.flatMap((k) => {
        const t = writeoffTotals.get(k);
        return [
          t?.peso ?? 0,
          t?.qtd ?? 0,
          (totalPesoProduzido > 0 && t ? (t.peso / totalPesoProduzido) * 100 : 0).toFixed(1),
        ];
      }),
    ]);
    downloadCsv('relatorio-producao-e-baixas', headers, rowsOut);
  };

  /**
   * Cabeçalho de um grupo de baixa: nome do DESTINO + sub-rótulo da
   * coluna (Peso / Qtd. Etiquetas / %), em duas linhas — é o agrupamento
   * visual de cada opção marcada na linha "Baixas:".
   */
  const wfHeader = (destName: string, sub: string) => (
    <Box component="span" sx={{ display: 'block', lineHeight: 1.35 }}>
      <Box component="span" sx={{ display: 'block', fontWeight: 700 }}>
        {destName}
      </Box>
      <Box
        component="span"
        sx={{ display: 'block', fontWeight: 500, color: 'text.secondary' }}
      >
        {sub}
      </Box>
    </Box>
  );
  /** Filete à esquerda marcando o início de cada grupo de destino. */
  const wfGroupBorder = { borderLeft: `1px solid ${colors.border.subtle}` } as const;

  /** Chave canônica de cada destino selecionado (ordem do cadastro). */
  const wfDestKeys = selectedWriteoffOptions.map(writeoffKey);

  /** Um grupo de 3 colunas (Peso · Qtd. Etiquetas · %) por destino marcado. */
  const writeoffColumns: ResponsiveTableColumn<ProductionReportRow>[] =
    selectedWriteoffOptions.flatMap((name, i) => {
      const destKey = wfDestKeys[i];
      return [
        {
          id: `wf${i}-peso`,
          header: wfHeader(name, 'Peso'),
          mobileLabel: `${name} — Peso`,
          headerSx: wfGroupBorder,
          sx: wfGroupBorder,
          cell: (r) => `${r.writeoffs[destKey]?.peso ?? 0}${unitSuffix(r.unit)}`,
        },
        {
          id: `wf${i}-qtd`,
          header: wfHeader(name, 'Qtd. Etiquetas'),
          mobileLabel: `${name} — Qtd. Etiquetas`,
          align: 'right',
          cell: (r) => r.writeoffs[destKey]?.qtd ?? 0,
        },
        {
          // % daquela baixa sobre o peso produzido DA LINHA (mesma base
          // de sempre, agora por destino).
          id: `wf${i}-pct`,
          header: wfHeader(name, '%'),
          mobileLabel: `${name} — %`,
          cell: (r) =>
            formatPercent(
              r.pesoProduzido > 0
                ? ((r.writeoffs[destKey]?.peso ?? 0) / r.pesoProduzido) * 100
                : 0,
            ),
        },
      ];
    });

  /** Colunas da tabela: fixas + um grupo de baixa por destino marcado. */
  const relTableColumns: ResponsiveTableColumn<ProductionReportRow>[] = [
    { id: 'data', header: 'Data', cell: (r) => formatDate(r.data) },
    {
      id: 'produto',
      header: 'Produto',
      primary: true,
      cell: (r) => (
        <Typography variant="body2" fontWeight={500}>
          {r.produto}
        </Typography>
      ),
    },
    { id: 'fornecedor', header: 'Fornecedor', cell: (r) => r.fornecedor },
    {
      id: 'lote',
      header: 'Lote do Produto',
      cell: (r) => (
        <Typography
          variant="body2"
          sx={{ fontFamily: 'monospace', fontSize: 13, color: colors.brand.navyDark }}
        >
          {r.lote}
        </Typography>
      ),
    },
    {
      id: 'loteOrigem',
      header: 'Lote de Origem',
      cell: (r) => (
        <Typography
          variant="body2"
          sx={{ fontFamily: 'monospace', fontSize: 13, color: colors.gray[400] }}
        >
          {r.loteOrigem}
        </Typography>
      ),
    },
    {
      id: 'pesoProduzido',
      header: 'Peso Total Produzido',
      cell: (r) => `${r.pesoProduzido}${unitSuffix(r.unit)}`,
    },
    {
      id: 'etiquetasProduzidas',
      header: 'Total de Etiquetas Produzidas',
      align: 'right',
      cell: (r) => r.etiquetasProduzidas,
    },
    {
      id: 'pesoEstoque',
      header: 'Peso em Estoque (atual)',
      cell: (r) => `${r.pesoEstoque}${unitSuffix(r.unit)}`,
    },
    {
      id: 'qtdEstoque',
      header: 'Etiquetas em Estoque (atual)',
      align: 'right',
      cell: (r) => r.qtdEstoque,
    },
    // ===== Colunas de BAIXA — um grupo por destino marcado =====
    ...writeoffColumns,
  ];

  /**
   * Linha de totais por coluna (rodapé da tabela): soma de cada coluna,
   * inclusive dentro de cada grupo de destino; o % do total é recalculado
   * sobre o peso produzido total (não é soma de percentuais).
   */
  const relFooterById = new Map<string, ReactNode>([
    ['data', '—'],
    ['produto', 'Total'],
    ['fornecedor', '—'],
    ['lote', '—'],
    ['loteOrigem', '—'],
    ['pesoProduzido', fmtG(totalPesoProduzido)],
    ['etiquetasProduzidas', totalEtiquetasProduzidas],
    ['pesoEstoque', fmtG(totalPesoEstoque)],
    ['qtdEstoque', totalQtdEstoque],
  ]);
  wfDestKeys.forEach((destKey, i) => {
    const t = writeoffTotals.get(destKey);
    relFooterById.set(`wf${i}-peso`, fmtG(t?.peso ?? 0));
    relFooterById.set(`wf${i}-qtd`, t?.qtd ?? 0);
    relFooterById.set(
      `wf${i}-pct`,
      formatPercent(
        totalPesoProduzido > 0 && t ? (t.peso / totalPesoProduzido) * 100 : 0,
      ),
    );
  });
  const relFooterCells = relTableColumns.map((c) => relFooterById.get(c.id) ?? '—');

  const exportPerdas = () => {
    downloadCsv(
      'relatorio-perdas',
      [
        'Data',
        'Produto',
        'Fornecedor',
        'Bruto (g)',
        'Limpo (g)',
        'Perda (g)',
        '% Perda',
        'Ganho (g)',
        'Lote',
        'Lote Origem',
      ],
      perdasHistory.map((p) => [
        formatDate(p.date),
        perdasProductName(p),
        p.supplier || '',
        p.rawWeightGrams,
        p.cleanWeightGrams,
        p.lossGrams,
        (p.lossPercentage ?? 0).toFixed(1),
        p.gainGrams ?? 0,
        p.lote || '',
        perdasRawLote(p),
      ]),
    );
  };

  const comprasRank: Record<BuyStatus, number> = { comprar: 0, sem: 1, ok: 2 };
  const comprasRows = aggs
    .filter((a) => isPurchaseProduct(a.product))
    .map((a) => ({
      product: a.product,
      count: a.count,
      weight: a.weight,
      status: buyStatusOf(a.product, a.weight),
    }))
    .filter((r) => {
      const q = comprasSearch.trim().toLowerCase();
      if (q && !r.product.name.toLowerCase().includes(q)) return false;
      if (comprasGroup && r.product.group !== comprasGroup) return false;
      if (comprasStatus && r.status !== comprasStatus) return false;
      return true;
    })
    .sort(
      (a, b) =>
        comprasRank[a.status] - comprasRank[b.status] ||
        a.product.name.localeCompare(b.product.name, 'pt-BR'),
    );

  const exportCompras = () => {
    downloadCsv(
      'relatorio-compras',
      ['Produto', 'Grupo', 'Armazenamento', 'Etiquetas', 'Peso Estoque (g)', 'Mínimo (g)', 'Status'],
      comprasRows.map((r) => [
        r.product.name,
        r.product.group,
        r.product.storageMethod,
        r.count,
        r.weight,
        r.product.minQuantity || 0,
        r.status === 'sem'
          ? 'Sem mínimo'
          : r.status === 'comprar'
            ? `Comprar (falta ${fmtG(r.product.minQuantity - r.weight, r.product.unit)})`
            : `OK (+${fmtG(r.weight - r.product.minQuantity, r.product.unit)})`,
      ]),
    );
  };

  const recvItems = stockItems
    .filter((i) => i.type === 'raw')
    .filter((i) => {
      const q = recvSearch.trim().toLowerCase();
      // Busca por produto OU número de lote da etiqueta.
      if (q && !i.product.productName.toLowerCase().includes(q) && !(i.lote ?? '').toLowerCase().includes(q)) {
        return false;
      }
      const d = (i.manipulationDate || i.createdAt).slice(0, 10);
      if (recvFrom && d < recvFrom) return false;
      if (recvTo && d > recvTo) return false;
      return true;
    })
    .sort((a, b) =>
      (b.manipulationDate || b.createdAt).localeCompare(a.manipulationDate || a.createdAt),
    );

  const exportRecebimento = () => {
    downloadCsv(
      'relatorio-recebimento',
      ['Data', 'Produto', 'Grupo', 'Peso (g)', 'Validade', 'QR', 'Lote', 'NF', 'Funcionário', 'Status'],
      recvItems.map((i) => [
        formatDate(i.manipulationDate || i.createdAt),
        i.product.productName,
        i.product.productGroup || '',
        i.weightGrams,
        formatDate(i.expiryDate),
        i.qrCode || '',
        i.lote || '',
        i.nf || '',
        i.employeeName || '',
        recvStatusLabel[i.status],
      ]),
    );
  };

  // Filtro de lote da aba Movimentações: casa o campo `lote` do movimento
  // (novos registros) ou o "Lote X" no motivo (registros antigos).
  const movLoteQuery = normalizeText(movLote.trim());
  const matchesMovLote = (m: StockMovement): boolean => {
    if (!movLoteQuery) return true;
    if (normalizeText(m.lote ?? '').includes(movLoteQuery)) return true;
    const escaped = movLoteQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`lote\\s*${escaped}`, 'i').test(stripBatchCodes(m.reason ?? ''));
  };

  const movRows = movements
    .filter((m) => {
      const q = movSearch.trim().toLowerCase();
      if (q && !m.product.productName.toLowerCase().includes(q)) {
        return false;
      }
      if (!matchesMovLote(m)) return false;
      if (movType && m.movementType !== movType) return false;
      if (movDest && movementDestination(m, registeredDestinations) !== movDest) return false;
      if (
        movMotivo.trim() &&
        !normalizeText(m.reason ?? '').includes(normalizeText(movMotivo.trim()))
      ) {
        return false;
      }
      const d = m.date.slice(0, 10);
      if (movFrom && d < movFrom) return false;
      if (movTo && d > movTo) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const exportMovimentacoes = () => {
    downloadCsv(
      'relatorio-movimentacoes',
      [
        'Data',
        'Tipo',
        'Produto',
        'Qtd. Itens',
        'Peso Total (g)',
        'Tipo Item',
        'Destino',
        'Informações',
        'Usuário',
      ],
      movRows.map((m) => [
        formatDate(m.date),
        movementTypeView(m).label,
        m.product.productName,
        m.quantity,
        m.weightGrams ?? 0,
        m.itemType === 'raw' ? 'Bruto' : m.itemType === 'portioned' ? 'Porcionado' : '',
        movementDestination(m, registeredDestinations),
        stripBatchCodes(m.reason),
        m.userName || '',
      ]),
    );
  };

  const prodBase = aggs
    .filter((a) => isProductionProduct(a.product))
    .map((a) => {
      const min = a.product.minPortionedQuantity;
      const below = min > 0 && a.portionedCount < min;
      const stats = outputStats.get(a.product._id);
      const latest = stats?.latest;
      const weights = stats?.weights ?? [];
      // Peso médio REAL do produto: média móvel das últimas saídas DELE
      // (nunca a média mista geral de tiras + iscas, ex.: 210g).
      const avgWeight = weights.length
        ? weights.reduce((s, w) => s + w, 0) / weights.length
        : null;
      // Peso da porção na PREVISÃO: campo do cadastro ("Peso da porção
      // (g)", só para itens porcionados) tem prioridade quando preenchido;
      // senão, cai na média automática de hoje. Só afeta esta previsão —
      // o porcionamento continua calculando o peso como sempre.
      const cadastroWeight =
        (a.product.portionWeightGrams ?? 0) > 0
          ? (a.product.portionWeightGrams as number)
          : null;
      const pesoPorcao = cadastroWeight ?? avgWeight;
      const deficit = below ? min - a.portionedCount : 0;

      // % de RENDIMENTO BRUTO do PRODUTO no último porcionamento que o
      // contém: (qtd × peso da porção) ÷ peso bruto daquele porcionamento
      // (62,95% p/ tiras, 23,24% p/ iscas no exemplo real). O percentual
      // de perda NÃO entra nesta etapa — o resto do bruto é perda, e o
      // rendimento completo sai no passo a passo abaixo.
      const latestOutput = latest
        ? portioningOutputs(latest).find((o) => o.productId === a.product._id)
        : undefined;
      const yieldPct =
        latest && latestOutput && latest.rawWeightGrams > 0
          ? ((latestOutput.portionsCount ?? 0) *
              (latestOutput.portionWeightGrams ?? 0)) /
            latest.rawWeightGrams
          : null;

      // Peso LÍQUIDO que falta produzir (déficit × peso da porção) e o
      // BRUTO correspondente: líquido ÷ % de rendimento bruto do produto.
      const missingClean = below && pesoPorcao ? deficit * pesoPorcao : 0;
      const brutoIndividual =
        missingClean > 0 && yieldPct ? Math.round(missingClean / yieldPct) : 0;
      // Sem histórico de porcionamento (ou sem % de rendimento) não há
      // previsão confiável — a linha avisa em vez de exibir número errado.
      const hasForecastData = Boolean(pesoPorcao && yieldPct);

      // Passo a passo do rendimento do bruto: saídas do último
      // porcionamento escaladas pelo bruto previsto + perda (o que sobra
      // do bruto). Ex.: 47,85kg bruto → 30,13kg tiras + 11,12kg iscas +
      // 6,60kg perda.
      let breakdown: { label: string; grams: number }[] | null = null;
      if (brutoIndividual > 0 && latest && latest.rawWeightGrams > 0) {
        const outs = portioningOutputs(latest);
        const ordered = [
          ...outs.filter((o) => o.productId === a.product._id),
          ...outs.filter((o) => o.productId !== a.product._id),
        ];
        const items = ordered.map((o) => ({
          label: o.productName,
          grams:
            (((o.portionsCount ?? 0) * (o.portionWeightGrams ?? 0)) /
              latest.rawWeightGrams) *
            brutoIndividual,
        }));
        const produced = items.reduce((s, i) => s + i.grams, 0);
        breakdown = [
          ...items,
          { label: 'perda', grams: Math.max(0, brutoIndividual - produced) },
        ];
      }

      return {
        product: a.product,
        portionedCount: a.portionedCount,
        min,
        below,
        deficit,
        pesoPorcao,
        yieldPct,
        missingClean,
        hasForecastData,
        breakdown,
        rawProductId: stats?.rawProductId ?? '',
        brutoIndividual,
        estimatedRaw: brutoIndividual,
      };
    });

  // REGRA DO GARGALO (total/KPI): subprodutos que saem da MESMA
  // matéria-prima compartilham o mesmo lote bruto — vale o MAIOR bruto
  // estimado, nunca a soma. Entre matérias-primas distintas, soma.
  // Na linha continua o bruto individual do produto (é o que se retira
  // para cobrir o déficit dele).
  const brutoByRaw = new Map<string, number>();
  for (const r of prodBase) {
    if (!r.below || r.brutoIndividual <= 0) continue;
    const key = r.rawProductId || `product:${r.product._id}`;
    brutoByRaw.set(key, Math.max(brutoByRaw.get(key) ?? 0, r.brutoIndividual));
  }

  const belowCount = prodBase.filter((r) => r.below).length;
  const estimatedRawTotal = [...brutoByRaw.values()].reduce((s, v) => s + v, 0);

  const prodRows = prodBase
    .filter((r) => {
      const q = prodSearch.trim().toLowerCase();
      if (
        q &&
        !r.product.name.toLowerCase().includes(q) &&
        !r.product.group.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (prodGroup && r.product.group !== prodGroup) return false;
      if (prodStatus === 'below' && !r.below) return false;
      if (prodStatus === 'sem' && r.min > 0) return false;
      if (prodStatus === 'ok' && (r.min <= 0 || r.below)) return false;
      return true;
    })
    .sort(
      (a, b) =>
        Number(b.below) - Number(a.below) ||
        a.product.name.localeCompare(b.product.name, 'pt-BR'),
    );

  const exportProducao = () => {
    downloadCsv(
      'relatorio-producao',
      [
        'Produto',
        'Grupo',
        'Porcionadas',
        'Mínimo',
        'Déficit',
        '% Rendimento Últ. (%)',
        'Peso Porção (g)',
        'Peso Líquido Previsto (g)',
        'Bruto Estimado (g)',
        'Rendimento Esperado',
        'Status',
      ],
      prodRows.map((r) => [
        r.product.name,
        r.product.group,
        r.portionedCount,
        r.min,
        r.below ? r.deficit : 0,
        r.yieldPct ? (r.yieldPct * 100).toFixed(2) : '',
        r.pesoPorcao ? Math.round(r.pesoPorcao) : '',
        r.below && r.missingClean > 0 ? Math.round(r.missingClean) : '',
        r.below && r.estimatedRaw > 0 ? r.estimatedRaw : '',
        r.breakdown
          ? r.breakdown.map((b) => `${b.label}: ${Math.round(b.grams)}g`).join(' + ')
          : '',
        r.below
          ? r.hasForecastData
            ? 'Abaixo do mínimo'
            : 'Abaixo do mínimo (sem dados de previsão)'
          : r.min <= 0
            ? 'Sem mínimo'
            : 'OK',
      ]),
    );
  };

  const loading = lp || li || lm || lt;

  return (
    <LoggedLayout>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3, minWidth: 0 }}>
        <Box
          sx={{
            width: 40,
            height: 40,
            flexShrink: 0,
            borderRadius: '50%',
            bgcolor: colors.brand.navyTint,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <BarChartIcon sx={{ color: colors.brand.navy }} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h5" fontWeight="bold">
            Relatórios
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Análise de perdas, controle de compras e movimentações
          </Typography>
        </Box>
      </Box>

      <Box className="print-only" sx={{ mb: 2 }}>
        <Typography variant="h6" fontWeight={700}>
          Relatórios — {REPORT_TAB_NAMES[tab]}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Emitido em {formatDate(new Date().toISOString())}
        </Typography>
      </Box>

      <ResponsiveTabs
        value={tab}
        onChange={(_, v: number) => setTab(v)}
        scrollButtons="auto"
        allowScrollButtonsMobile
        className="no-print"
        sx={{
          bgcolor: colors.status.neutralTint,
          borderRadius: 2,
          padding: '6px 8px',
          minHeight: 40,
          mb: 3,
          maxWidth: '100%',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          '& .MuiTabs-flexContainer': { gap: 0.5, flexWrap: 'nowrap' },
          '& .MuiTabs-indicator': { display: 'none' },
          '& .MuiTab-root': {
            textTransform: 'none',
            color: colors.status.neutral,
            minHeight: 36,
            py: 0.75,
            px: 1.5,
            borderRadius: 1.5,
            mx: 0.25,
            fontSize: '0.875rem',
            whiteSpace: 'nowrap',
            maxWidth: '100%',
            '&.Mui-selected': {
              bgcolor: colors.common.white,
              color: colors.brand.navy,
              fontWeight: 600,
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            },
          },
        }}
      >
        <Tab
          label="Perdas"
          icon={<TrendingDownIcon sx={{ fontSize: 18 }} />}
          iconPosition="start"
        />
        <Tab
          label="Compras"
          icon={<ShoppingCartIcon sx={{ fontSize: 18 }} />}
          iconPosition="start"
        />
        <Tab
          label="Recebimento"
          icon={<Inventory2Icon sx={{ fontSize: 18 }} />}
          iconPosition="start"
        />
        <Tab
          label="Movimentações"
          icon={<SwapHorizIcon sx={{ fontSize: 18 }} />}
          iconPosition="start"
        />
        <Tab
          label="Produção"
          icon={<ContentCutIcon sx={{ fontSize: 18 }} />}
          iconPosition="start"
        />
      </ResponsiveTabs>

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      ) : (
        <>
          {tab === 0 && (
            <Box>
              <Box sx={toolbarSx} className="no-print">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <FilterListIcon sx={{ color: colors.brand.navy, fontSize: 20 }} />
                  <Typography variant="subtitle2" fontWeight={700}>
                    Filtros:
                  </Typography>
                </Box>
                <SelectFilter
                  value={perdasGroup}
                  onChange={setPerdasGroup}
                  options={groupOptions}
                  minWidth={190}
                />
                <SearchField
                  value={perdasSearch}
                  onChange={setPerdasSearch}
                  placeholder="Buscar por produto ou lote..."
                />
                <SelectFilter
                  value={perdasSupplier}
                  onChange={setPerdasSupplier}
                  options={perdasSupplierOptions}
                  minWidth={210}
                />
                <DateRangeField
                  from={perdasFrom}
                  to={perdasTo}
                  onFrom={setPerdasFrom}
                  onTo={setPerdasTo}
                />
              </Box>

              <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
                <ExportButtons onExcel={exportPerdas} onPdf={printReport} />
              </Box>

              <Box sx={kpiGrid4}>
                <KpiCard
                  label="Total Bruto"
                  value={formatKg(rawSum)}
                  icon={<ScaleIcon />}
                  iconBg={colors.brand.navyTint}
                  iconColor={colors.brand.navy}
                />
                <KpiCard
                  label="Total Limpo"
                  value={formatKg(cleanSum)}
                  icon={<ScaleIcon />}
                  iconBg={colors.brand.navyTint}
                  iconColor={colors.brand.navy}
                />
                <KpiCard
                  label="Total Perdido"
                  value={formatKg(lossSum)}
                  icon={<TrendingDownIcon />}
                  iconBg={colors.status.dangerTint}
                  iconColor={colors.status.danger}
                />
                <KpiCard
                  label="% Perda Geral"
                  value={`${generalLossPct.toFixed(1)}%`}
                  icon={<PercentIcon />}
                  iconBg={colors.status.warningTint}
                  iconColor={colors.status.warning}
                />
              </Box>

              <Box sx={{ ...cardSx, p: 2, mb: 2 }}>
                <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>
                  Rendimento
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={productLossRows}
                  rowKey={(r) => r.productId}
                  columns={[
                    { id: 'produto', header: 'Produto', primary: true, cell: (r) => r.name },
                    {
                      // Rendimento líquido (ganhos − perdas): "+" em preto
                      // quando é ganho, "−" em vermelho quando é perda,
                      // zero em preto sem sinal.
                      id: 'rendimento',
                      header: 'Rendimento',
                      cell: (r) =>
                        r.rend > 0 ? (
                          <Typography fontWeight={700}>{`+${fmtG(r.rend, r.unit)}`}</Typography>
                        ) : r.rend < 0 ? (
                          <Typography fontWeight={700} sx={{ color: colors.status.danger }}>
                            {`−${fmtG(-r.rend, r.unit)}`}
                          </Typography>
                        ) : (
                          <Typography fontWeight={700}>{fmtG(0, r.unit)}</Typography>
                        ),
                    },
                    {
                      id: 'pctRendimento',
                      header: '% Rendimento',
                      cell: (r) => (
                        <ToneChip
                          label={`${r.rend > 0 ? '+' : r.rend < 0 ? '−' : ''}${Math.abs(r.rendPct).toFixed(1)}%`}
                          tone={r.rend < 0 ? 'red' : 'green'}
                        />
                      ),
                    },
                    { id: 'registos', header: 'Registos', cell: (r) => r.count },
                  ]}
                />
              </Box>

              <Box sx={{ ...cardSx, p: 2 }}>
                <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>
                  Histórico de Porcionamentos
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={perdasHistory}
                  rowKey={(p) => p._id}
                  columns={[
                    { id: 'data', header: 'Data', cell: (p) => formatDate(p.date) },
                    {
                      id: 'produto',
                      header: 'Produto',
                      primary: true,
                      cell: (p) => perdasProductName(p),
                    },
                    {
                      id: 'fornecedor',
                      header: 'Fornecedor',
                      cell: (p) => p.supplier || '—',
                    },
                    { id: 'lote', header: 'Lote', cell: (p) => p.lote || '—' },
                    {
                      id: 'loteOrigem',
                      header: 'Lote Origem',
                      cell: (p) => perdasRawLote(p) || '—',
                    },
                    {
                      id: 'bruto',
                      header: 'Bruto',
                      cell: (p) => `${p.rawWeightGrams}${unitSuffix(p.unit)}`,
                    },
                    {
                      id: 'limpo',
                      header: 'Limpo',
                      cell: (p) => `${p.cleanWeightGrams}${unitSuffix(p.unit)}`,
                    },
                    {
                      id: 'perda',
                      header: 'Perda',
                      cell: (p) => (
                        <Typography fontWeight={700} sx={{ color: colors.status.danger }}>
                          {fmtG(p.lossGrams, p.unit)}
                        </Typography>
                      ),
                    },
                    {
                      id: 'pct',
                      header: '% Perda',
                      cell: (p) => (
                        <ToneChip
                          label={`${(p.lossPercentage ?? 0).toFixed(1)}%`}
                          tone="green"
                        />
                      ),
                    },
                  ]}
                />
              </Box>

              {/* ===== Relatório de Produção e Baixas (migrado da aba Histórico) ===== */}
              <Box sx={{ ...cardSx, p: 2, mt: 2 }}>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1.5,
                    flexWrap: 'wrap',
                    mb: 2,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" fontWeight={700}>
                      Relatório de Produção e Baixas
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Uma linha por produto porcionado gerado: produção total, estoque atual,
                      vendas e baixas do período (colunas de baixa fixas: Peso Kg/L,
                      Porcentagem % e Porções)
                    </Typography>
                  </Box>
                  <ExportButtons onExcel={exportProducaoBaixas} onPdf={printReport} />
                </Box>

                {/* Filtros no mesmo estilo do resto da aba: grupo, produto,
                    fornecedor e período. */}
                <Box
                  className="no-print"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 1.5,
                    mb: 2,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <FilterListIcon sx={{ color: colors.brand.navy, fontSize: 20 }} />
                    <Typography variant="subtitle2" fontWeight={700}>
                      Filtros:
                    </Typography>
                  </Box>
                  <SelectFilter
                    value={relGroup}
                    onChange={(v) => {
                      setRelGroup(v);
                      setRelProduct('');
                    }}
                    options={relGroupOptions}
                    minWidth={190}
                  />
                  <SelectFilter
                    value={relProduct}
                    onChange={setRelProduct}
                    options={relProductOptions}
                    minWidth={210}
                  />
                  <SelectFilter
                    value={relSupplier}
                    onChange={setRelSupplier}
                    options={relSupplierOptions}
                    minWidth={210}
                  />
                  <DateRangeField
                    from={relFrom}
                    to={relTo}
                    onFrom={setRelFrom}
                    onTo={setRelTo}
                  />
                </Box>

                {/* Baixas: todos os destinos registrados como "Baixar"
                    (Cadastros → Destinos) + "Todas as opções" — filtram e
                    montam OS GRUPOS de colunas de baixa do Relatório de
                    Produção e Baixas (Rendimento e Histórico mudam apenas
                    pelos filtros de cima). Desmarcar "Todas" desmarca todas
                    as individuais (sem opção → sem colunas de baixa, com
                    aviso); clicar numa individual com "Todas" marcada
                    exclui só aquele destino. */}
                <Box
                  className="no-print"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 0.5,
                    mb: 1.5,
                  }}
                >
                  <Typography variant="subtitle2" fontWeight={700} sx={{ mr: 1 }}>
                    Baixas:
                  </Typography>
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={relAllWriteoffs}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setRelAllWriteoffs(true);
                            setRelWriteoffs([]);
                          } else {
                            // Desmarcar "Todas" desmarca TAMBÉM todas as
                            // opções individuais — nenhuma opção marcada
                            // esconde os grupos de baixa (com aviso) em vez
                            // de exibir números antigos.
                            setRelAllWriteoffs(false);
                            setRelWriteoffs([]);
                          }
                        }}
                      />
                    }
                    label={<Typography variant="body2">Todas as opções</Typography>}
                    sx={{ mr: 1 }}
                  />
                  {writeoffFilterOptions.map((name) => (
                    <FormControlLabel
                      key={name}
                      control={
                        <Checkbox
                          size="small"
                          checked={relAllWriteoffs || relWriteoffs.includes(name)}
                          onChange={() => toggleRelWriteoff(name)}
                        />
                      }
                      label={<Typography variant="body2">{name}</Typography>}
                      sx={{ mr: 0.5 }}
                    />
                  ))}
                </Box>

                {/* Sem nenhuma opção de baixa marcada os grupos de colunas
                    somem e o aviso ocupa o lugar — nenhum dado de baixa
                    aparece sem seleção. As de VENDA continuam fora da
                    tabela. */}
                {selectedWriteoffOptions.length === 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    Selecione ao menos uma opção de baixa para exibir as colunas de baixa.
                  </Typography>
                )}
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={productionReportRows}
                  rowKey={(r) => r.key}
                  emptyMessage="Nenhum porcionamento para os filtros selecionados"
                  footerCells={
                    productionReportRows.length > 0 ? relFooterCells : undefined
                  }
                  footerNote={
                    productionReportRows.length > 0 ? (
                      <Typography variant="body2" fontWeight={700}>
                        Produzido: {totalEtiquetasProduzidas} etiqueta(s) ({totalPesoProduzido}g)
                        {' · '}
                        Em estoque: {totalQtdEstoque} etiqueta(s) ({totalPesoEstoque}g)
                        {totalVendaQtd > 0 &&
                          ` · Venda: ${totalVendaQtd} porção(ões) (${totalVendaPeso}g)`}
                      </Typography>
                    ) : undefined
                  }
                  columns={relTableColumns}
                />
              </Box>
            </Box>
          )}

          {tab === 1 && (
            <Box>
              <Box sx={toolbarSx} className="no-print">
                <SearchField
                  value={comprasSearch}
                  onChange={setComprasSearch}
                  placeholder="Buscar por produto..."
                />
                <SelectFilter
                  value={comprasGroup}
                  onChange={setComprasGroup}
                  options={groupOptions}
                />
                <SelectFilter
                  value={comprasStatus}
                  onChange={setComprasStatus}
                  options={comprasStatusOptions}
                />
                <Box sx={{ ml: 'auto' }}>
                  <ExportButtons onExcel={exportCompras} onPdf={printReport} />
                </Box>
              </Box>

              <Box sx={{ ...cardSx, p: 2 }}>
                <Typography variant="h6" fontWeight={700}>
                  Relatório de Estoque para Compras
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Comparação baseada no peso total em estoque vs. peso mínimo definido
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={comprasRows}
                  rowKey={(r) => r.product._id}
                  rowSx={(r) => (r.status === 'comprar' ? rowRedSx : undefined)}
                  columns={[
                    {
                      id: 'produto',
                      header: 'Produto',
                      primary: true,
                      cell: (r) => <Typography fontWeight={500}>{r.product.name}</Typography>,
                    },
                    { id: 'grupo', header: 'Grupo', cell: (r) => r.product.group },
                    {
                      id: 'armazenamento',
                      header: 'Armazenamento',
                      cell: (r) => r.product.storageMethod,
                    },
                    { id: 'etiquetas', header: 'Etiquetas', cell: (r) => r.count },
                    {
                      id: 'peso',
                      header: 'Peso em Estoque',
                      cell: (r) => <WeightPair grams={r.weight} unit={r.product.unit} />,
                    },
                    {
                      id: 'minimo',
                      header: 'Mínimo',
                      cell: (r) =>
                        r.product.minQuantity
                          ? formatQuantity(r.product.minQuantity, r.product.unit)
                          : '—',
                    },
                    {
                      id: 'status',
                      header: 'Status',
                      fullWidthOnMobile: true,
                      cell: (r) =>
                        r.status === 'sem' ? (
                          <Typography variant="body2" color="text.secondary">
                            Sem mínimo
                          </Typography>
                        ) : r.status === 'comprar' ? (
                          <SolidRedChip
                            label={`Comprar (falta ${fmtG(r.product.minQuantity - r.weight, r.product.unit)})`}
                          />
                        ) : (
                          <ToneChip
                            label={`OK (+${fmtG(r.weight - r.product.minQuantity, r.product.unit)})`}
                            tone="green"
                          />
                        ),
                    },
                  ]}
                />
              </Box>
            </Box>
          )}

          {tab === 2 && (
            <Box>
              <Box sx={toolbarSx} className="no-print">
                <SearchField
                  value={recvSearch}
                  onChange={setRecvSearch}
                  placeholder="Buscar por produto ou lote..."
                />
                <DateRangeField from={recvFrom} to={recvTo} onFrom={setRecvFrom} onTo={setRecvTo} />
                <Box sx={{ ml: 'auto' }}>
                  <ExportButtons onExcel={exportRecebimento} onPdf={printReport} />
                </Box>
              </Box>

              <Box sx={{ ...cardSx, p: 2 }}>
                <Typography variant="h6" fontWeight={700}>
                  Histórico de Recebimento
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {recvItems.length} itens brutos registrados
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={recvItems}
                  rowKey={(i) => i._id}
                  columns={[
                    {
                      id: 'data',
                      header: 'Data',
                      cell: (i) => formatDate(i.manipulationDate || i.createdAt),
                    },
                    {
                      id: 'produto',
                      header: 'Produto',
                      primary: true,
                      cell: (i) => i.product.productName,
                    },
                    { id: 'grupo', header: 'Grupo', cell: (i) => i.product.productGroup || '—' },
                    {
                      id: 'peso',
                      header: 'Peso',
                      cell: (i) => (
                        <WeightPair grams={i.weightGrams} unit={productMap.get(i.product.productId)?.unit} />
                      ),
                    },
                    { id: 'validade', header: 'Validade', cell: (i) => formatDate(i.expiryDate) },
                    { id: 'qr', header: 'QR', cell: (i) => i.qrCode || '—' },
                    { id: 'lote', header: 'Lote', cell: (i) => i.lote || '—' },
                    { id: 'nf', header: 'NF', cell: (i) => i.nf || '—' },
                    { id: 'funcionario', header: 'Funcionário', cell: (i) => i.employeeName || '—' },
                    {
                      id: 'status',
                      header: 'Status',
                      fullWidthOnMobile: true,
                      cell: (i) => recvStatusChip(i.status),
                    },
                  ]}
                />
              </Box>
            </Box>
          )}

          {tab === 3 && (
            <Box>
              <Box sx={toolbarSx} className="no-print">
                <SearchField
                  value={movSearch}
                  onChange={setMovSearch}
                  placeholder="Buscar por produto..."
                />
                <SearchField
                  value={movLote}
                  onChange={setMovLote}
                  placeholder="Buscar por lote..."
                />
                <SearchField
                  value={movMotivo}
                  onChange={setMovMotivo}
                  placeholder="Filtrar por informações..."
                />
                <SelectFilter value={movType} onChange={setMovType} options={movTypeOptions} />
                <SelectFilter
                  value={movDest}
                  onChange={setMovDest}
                  options={movDestOptions}
                  minWidth={190}
                />
                <DateRangeField from={movFrom} to={movTo} onFrom={setMovFrom} onTo={setMovTo} />
                <Box sx={{ ml: 'auto' }}>
                  <ExportButtons onExcel={exportMovimentacoes} onPdf={printReport} />
                </Box>
              </Box>

              <Box sx={{ ...cardSx, p: 2 }}>
                <Typography variant="h6" fontWeight={700}>
                  Histórico de Movimentações
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {movRows.length} registros
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={movRows}
                  rowKey={(m) => m._id}
                  columns={[
                    { id: 'data', header: 'Data', cell: (m) => formatDate(m.date) },
                    {
                      id: 'tipo',
                      header: 'Tipo',
                      cell: (m) => {
                        const view = movementTypeView(m);
                        return (
                          <Chip
                            label={view.label}
                            size="small"
                            sx={{
                              bgcolor: view.bgcolor,
                              color: view.color,
                              fontWeight: 600,
                              borderRadius: 1.5,
                            }}
                          />
                        );
                      },
                    },
                    {
                      id: 'produto',
                      header: 'Produto',
                      primary: true,
                      cell: (m) => (
                        <Typography variant="body2" fontWeight={500}>
                          {m.product.productName}
                        </Typography>
                      ),
                    },
                    { id: 'qtd', header: 'Qtd. Itens', cell: (m) => m.quantity },
                    {
                      id: 'peso',
                      header: 'Peso Total',
                      cell: (m) => (
                        <WeightPair
                          grams={m.weightGrams ?? null}
                          unit={productMap.get(m.product.productId)?.unit}
                        />
                      ),
                    },
                    {
                      id: 'tipoItem',
                      header: 'Tipo Item',
                      cell: (m) =>
                        m.itemType ? (
                          <Chip
                            label={m.itemType === 'raw' ? 'Bruto' : 'Porcionado'}
                            size="small"
                            sx={{ bgcolor: colors.status.neutralTint, color: colors.status.neutral, borderRadius: 1.5 }}
                          />
                        ) : (
                          '—'
                        ),
                    },
                    {
                      id: 'destino',
                      header: 'Destino',
                      cell: (m) => movementDestination(m, registeredDestinations),
                    },
                    {
                      id: 'usuario',
                      header: 'Usuário',
                      cell: (m) => m.userName || '—',
                    },
                    {
                      id: 'informacoes',
                      header: 'Informações',
                      fullWidthOnMobile: true,
                      cell: (m) => stripBatchCodes(m.reason) || '—',
                    },
                  ]}
                />
              </Box>
            </Box>
          )}

          {tab === 4 && (
            <Box>
              <Box sx={kpiGrid4}>
                <KpiCard
                  label="Produtos"
                  value={products.length}
                  icon={<InventoryIcon />}
                  iconBg={colors.brand.navyTint}
                  iconColor={colors.brand.navy}
                />
                <KpiCard
                  label="Abaixo do Mínimo"
                  value={belowCount}
                  icon={<WarningAmberIcon />}
                  iconBg={colors.status.dangerTint}
                  iconColor={colors.status.danger}
                />
                <KpiCard
                  label="Porcionadas em Estoque"
                  value={portionedInStock.length}
                  icon={<ContentCutIcon />}
                  iconBg={colors.status.successTint}
                  iconColor={colors.status.success}
                />
                <KpiCard
                  label="Bruto Estimado a Retirar"
                  value={formatKg(estimatedRawTotal)}
                  icon={<ScaleIcon />}
                  iconBg={colors.status.warningTint}
                  iconColor={colors.status.warning}
                />
              </Box>

              <Box sx={toolbarSx} className="no-print">
                <SearchField
                  value={prodSearch}
                  onChange={setProdSearch}
                  placeholder="Buscar por produto ou grupo..."
                />
                <SelectFilter value={prodGroup} onChange={setProdGroup} options={groupOptions} />
                <SelectFilter
                  value={prodStatus}
                  onChange={setProdStatus}
                  options={prodStatusOptions}
                />
                <Box sx={{ ml: 'auto' }}>
                  <ExportButtons onExcel={exportProducao} onPdf={printReport} />
                </Box>
              </Box>

              <Box sx={{ ...cardSx, p: 2 }}>
                <Typography variant="h6" fontWeight={700}>
                  Relatório de Produção (Porcionadas)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Quantidade de etiquetas porcionadas em estoque vs. mínimo definido. O bruto
                  estimado usa o peso da porção e o rendimento bruto do produto no último
                  porcionamento — sem considerar a perda nesta etapa.
                </Typography>
                <ResponsiveTable
                  paper={false}
                  size="small"
                  loading={loading}
                  headerCellSx={thSx}
                  rows={prodRows}
                  rowKey={(r) => r.product._id}
                  rowSx={(r) => (r.below ? rowRedSx : undefined)}
                  columns={[
                    {
                      id: 'produto',
                      header: 'Produto',
                      primary: true,
                      cell: (r) => <Typography fontWeight={500}>{r.product.name}</Typography>,
                    },
                    { id: 'grupo', header: 'Grupo', cell: (r) => r.product.group },
                    {
                      id: 'porcionadas',
                      header: 'Porcionadas em Estoque',
                      cell: (r) => r.portionedCount,
                    },
                    { id: 'minimo', header: 'Mínimo', cell: (r) => (r.min > 0 ? r.min : '—') },
                    {
                      id: 'deficit',
                      header: 'Déficit',
                      cell: (r) =>
                        r.below ? (
                          <Typography fontWeight={700} sx={{ color: colors.status.danger }}>
                            {r.deficit}
                          </Typography>
                        ) : (
                          '—'
                        ),
                    },
                    {
                      // % de rendimento bruto do PRODUTO no último
                      // porcionamento que o contém (sem perda na conta).
                      id: 'yieldPct',
                      header: '% Rendimento (últ. porcion.)',
                      cell: (r) =>
                        r.yieldPct ? (
                          <ToneChip label={`${(r.yieldPct * 100).toFixed(2)}%`} tone="green" />
                        ) : (
                          '—'
                        ),
                    },
                    {
                      // Peso da porção usado na previsão: campo do
                      // cadastro (se preenchido) → média automática.
                      id: 'pesoPorcao',
                      header: 'Peso Porção',
                      cell: (r) =>
                        r.pesoPorcao
                          ? `${Math.round(r.pesoPorcao)}${unitSuffix(r.product.unit)}`
                          : '—',
                    },
                    {
                      // Passo a passo completo: déficit × peso da porção =
                      // líquido → ÷ % de rendimento = bruto; e o rendimento
                      // do bruto (saídas escaladas + perda), como no
                      // relatório de produção.
                      id: 'brutoEstimado',
                      header: 'Bruto Estimado a Retirar',
                      fullWidthOnMobile: true,
                      cell: (r) => {
                        if (!r.below) return '—';
                        if (!(r.estimatedRaw > 0)) {
                          return r.hasForecastData ? (
                            '—'
                          ) : (
                            <Typography variant="caption" color="text.secondary">
                              sem dados de previsão
                            </Typography>
                          );
                        }
                        return (
                          <Box sx={{ minWidth: 0 }}>
                            <Typography fontWeight={700} sx={{ color: colors.status.warning }}>
                              {formatUnitTotal(r.estimatedRaw, r.product.unit)}
                            </Typography>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ display: 'block' }}
                            >
                              {r.deficit} × {Math.round(r.pesoPorcao ?? 0)}
                              {unitSuffix(r.product.unit)} ={' '}
                              {formatUnitTotal(r.missingClean, r.product.unit)} líquido ÷{' '}
                              {((r.yieldPct ?? 0) * 100).toFixed(2)}%
                            </Typography>
                            {r.breakdown && (
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                sx={{ display: 'block' }}
                              >
                                →{' '}
                                {r.breakdown
                                  .map(
                                    (b, i) =>
                                      `${formatUnitTotal(b.grams, r.product.unit)} ${b.label}${
                                        i < r.breakdown!.length - 1 ? ' +' : ''
                                      }`,
                                  )
                                  .join(' ')}
                              </Typography>
                            )}
                          </Box>
                        );
                      },
                    },
                    {
                      id: 'status',
                      header: 'Status',
                      fullWidthOnMobile: true,
                      cell: (r) =>
                        r.below ? (
                          <SolidRedChip label="Abaixo do mínimo" withWarning />
                        ) : r.min <= 0 ? (
                          <ToneChip label="Sem mínimo" tone="gray" />
                        ) : (
                          <ToneChip label="OK" tone="green" />
                        ),
                    },
                  ]}
                />
              </Box>
            </Box>
          )}
        </>
      )}
    </LoggedLayout>
  );
}