// Shape of a niche preset: the salon card, its catalog and weekly schedules (06-architecture §5).
import type { Localized, PresetId, ServicePaymentMode, ThemeId } from "../../shared/types";

/** "HH:MM"–"HH:MM" pairs per weekday; weekday keys 0 = Monday … 6 = Sunday. Missing day = day off. */
export type WeekPlan = Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, [string, string][]>>;

export interface PresetCategory {
  key: string;
  name: Localized;
  /** lucide-react icon name, mapped to a component in the Mini App. */
  icon: string;
}

export interface PresetService {
  key: string;
  category: string;
  name: Localized;
  /** Whole hryvnias (converted to kopiyky by presetCatalog). */
  priceUah: number;
  /** Multiple of 15. */
  durationMin: number;
  paymentMode?: ServicePaymentMode;
  icon: string;
}

export interface PresetMaster {
  /** Also the photo file name: /media/<preset>/<key>.webp */
  key: string;
  name: string;
  title: Localized;
  services: string[];
  hours: WeekPlan;
  breaks: WeekPlan;
}

export interface Preset {
  id: PresetId;
  theme: ThemeId;
  name: string;
  /** Short name for messages ("Lumi"). */
  short: string;
  tagline: Localized;
  description: Localized;
  address: Localized;
  lat: number;
  lng: number;
  cover: string;
  /** Master whose role the demo visitor plays (06-architecture §4). */
  demoMasterKey: string;
  categories: PresetCategory[];
  services: PresetService[];
  masters: PresetMaster[];
}
