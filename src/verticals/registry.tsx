import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { IconName } from '../components/Icon';

export type VerticalCode =
  | 'commerce'
  | 'restaurant'
  | 'barbershop'
  | 'pharmacy'
  | 'hospitality';

export interface VerticalWorkspaceProps {
  companyId: string;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
}

export interface VerticalDefinition {
  code: VerticalCode;
  name: string;
  description: string;
  icon: IconName;
  emblem: string;
  theme: {
    accent: string;
    accentStrong: string;
    surface: string;
    surfaceSoft: string;
  };
  tabs: Array<{ id: string; label: string }>;
  component: LazyExoticComponent<ComponentType<VerticalWorkspaceProps>>;
}

function commerce(): VerticalDefinition {
  return {
    code: 'commerce',
    name: 'Comércio',
    description: 'Vendas rápidas, stock, promoções e devoluções.',
    icon: 'store',
    emblem: '▣',
    theme: { accent: '#b7794d', accentStrong: '#7d4728', surface: '#fffaf5', surfaceSoft: '#f7eee4' },
    tabs: [
      { id: 'pos', label: 'Caixa' },
      { id: 'promotions', label: 'Promoções' },
      { id: 'returns', label: 'Devoluções' },
    ],
    component: lazy<ComponentType<VerticalWorkspaceProps>>(() => import('./commerce').then(({ CommercePage }) => ({ default: CommercePage }))),
  };
}

function restaurant(): VerticalDefinition {
  return {
    code: 'restaurant',
    name: 'Restaurante',
    description: 'Mesas, pedidos, cozinha e contas.',
    icon: 'utensils',
    emblem: '♨',
    theme: { accent: '#c65d3a', accentStrong: '#8e3b28', surface: '#fffaf7', surfaceSoft: '#f8ebe5' },
    tabs: [
      { id: 'floor', label: 'Sala' },
      { id: 'orders', label: 'Pedidos' },
      { id: 'kitchen', label: 'Cozinha' },
      { id: 'menu', label: 'Carta' },
    ],
    component: lazy<ComponentType<VerticalWorkspaceProps>>(() => import('./restaurant').then(({ RestaurantPage }) => ({ default: RestaurantPage }))),
  };
}

function barbershop(): VerticalDefinition {
  return {
    code: 'barbershop',
    name: 'Barbearia',
    description: 'Agenda, profissionais, serviços e comissões.',
    icon: 'scissors',
    emblem: '✂',
    theme: { accent: '#b24c79', accentStrong: '#7d3154', surface: '#fff9fb', surfaceSoft: '#f7eaf1' },
    tabs: [
      { id: 'appointments', label: 'Agenda' },
      { id: 'professionals', label: 'Profissionais' },
      { id: 'services', label: 'Serviços' },
      { id: 'commissions', label: 'Comissões' },
    ],
    component: lazy<ComponentType<VerticalWorkspaceProps>>(() => import('./barbershop').then(({ BarbershopPage }) => ({ default: BarbershopPage }))),
  };
}

function pharmacy(): VerticalDefinition {
  return {
    code: 'pharmacy',
    name: 'Farmácia',
    description: 'Atendimento de balcão, medicamentos, lotes, validade e prescrições.',
    icon: 'pill',
    emblem: '+',
    theme: { accent: '#3b8c7a', accentStrong: '#246557', surface: '#f8fcfa', surfaceSoft: '#eaf5f1' },
    tabs: [
      { id: 'dispensing', label: 'Balcão' },
      { id: 'stock', label: 'Medicamentos' },
      { id: 'batches', label: 'Lotes e validade' },
      { id: 'prescriptions', label: 'Prescrições' },
    ],
    component: lazy<ComponentType<VerticalWorkspaceProps>>(() => import('./pharmacy').then(({ PharmacyPage }) => ({ default: PharmacyPage }))),
  };
}

function hospitality(): VerticalDefinition {
  return {
    code: 'hospitality',
    name: 'Hotelaria',
    description: 'Quartos, reservas, estadias e limpeza.',
    icon: 'bed',
    emblem: '⌂',
    theme: { accent: '#5f7ea6', accentStrong: '#3d5e82', surface: '#f8fbfd', surfaceSoft: '#edf3f8' },
    tabs: [
      { id: 'rooms', label: 'Quartos' },
      { id: 'reservations', label: 'Reservas' },
      { id: 'housekeeping', label: 'Limpeza' },
    ],
    component: lazy<ComponentType<VerticalWorkspaceProps>>(() => import('./hospitality').then(({ HospitalityPage }) => ({ default: HospitalityPage }))),
  };
}

// O build desktop dedicado define a vertical como constante. As comparações
// diretas permitem ao bundler eliminar definições e chunks não selecionados.
const supportedVerticals: readonly VerticalCode[] = [
  'commerce',
  'restaurant',
  'barbershop',
  'pharmacy',
  'hospitality',
];
export const bundledVerticalCode: VerticalCode | null = supportedVerticals.includes(
  __AGATHA_PRODUCT_VERTICAL__ as VerticalCode,
)
  ? __AGATHA_PRODUCT_VERTICAL__ as VerticalCode
  : null;

export const verticalRegistry: readonly VerticalDefinition[] = __AGATHA_PRODUCT_VERTICAL__ === 'commerce'
  ? [commerce()]
  : __AGATHA_PRODUCT_VERTICAL__ === 'restaurant'
    ? [restaurant()]
    : __AGATHA_PRODUCT_VERTICAL__ === 'barbershop'
      ? [barbershop()]
      : __AGATHA_PRODUCT_VERTICAL__ === 'pharmacy'
        ? [pharmacy()]
        : __AGATHA_PRODUCT_VERTICAL__ === 'hospitality'
          ? [hospitality()]
          : [commerce(), restaurant(), barbershop(), pharmacy(), hospitality()];

export function getVertical(code: string): VerticalDefinition | undefined {
  return verticalRegistry.find((vertical) => vertical.code === code);
}
