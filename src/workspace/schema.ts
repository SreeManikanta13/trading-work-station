/**
 * Workspace data model. The Zod schemas are the single source of truth: TypeScript types
 * are inferred from them, and the same schemas validate imported files and restored state.
 */
import { z } from 'zod';

export const PANEL_TYPES = ['watchlist', 'orderBook', 'trades', 'chart'] as const;
export const BREAKPOINTS = ['lg', 'md', 'sm'] as const;

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(60);

export const LayoutItemSchema = z.object({
  i: id,
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().min(1),
  h: z.number().int().min(1),
});

const layoutList = z.array(LayoutItemSchema);

export const GridLayoutsSchema = z.object({ lg: layoutList, md: layoutList, sm: layoutList });

export const ClusterSchema = z.object({
  id,
  name,
  symbol: z.string().regex(/^[A-Z0-9]{2,20}$/, 'Expected a Binance symbol such as BTCUSDT'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const ScreenSchema = z.object({ id, name });

export const PanelSchema = z.object({
  id,
  type: z.enum(PANEL_TYPES),
  clusterId: id,
  screenId: id,
});

export const WorkspaceSchema = z
  .object({
    id,
    name,
    screens: z.array(ScreenSchema).min(1),
    clusters: z.array(ClusterSchema).min(1),
    panels: z.array(PanelSchema),
    layouts: GridLayoutsSchema,
  })
  .superRefine((ws, ctx) => {
    // Ids must be unique within each collection: they key React elements and layout items.
    const reportDuplicates = (path: string, ids: string[]) => {
      const seen = new Set<string>();
      ids.forEach((value, index) => {
        if (seen.has(value)) ctx.addIssue({ code: 'custom', path: [path, index], message: `Duplicate id "${value}"` });
        seen.add(value);
      });
    };
    reportDuplicates('screens', ws.screens.map((s) => s.id));
    reportDuplicates('clusters', ws.clusters.map((c) => c.id));
    reportDuplicates('panels', ws.panels.map((p) => p.id));
    for (const bp of BREAKPOINTS) {
      const seen = new Set<string>();
      ws.layouts[bp].forEach((item, index) => {
        if (seen.has(item.i)) {
          ctx.addIssue({ code: 'custom', path: ['layouts', bp, index], message: `Duplicate layout item "${item.i}"` });
        }
        seen.add(item.i);
      });
    }

    const clusterIds = new Set(ws.clusters.map((c) => c.id));
    const screenIds = new Set(ws.screens.map((s) => s.id));
    ws.panels.forEach((panel, index) => {
      if (!clusterIds.has(panel.clusterId)) {
        ctx.addIssue({ code: 'custom', path: ['panels', index, 'clusterId'], message: 'Unknown cluster' });
      }
      if (!screenIds.has(panel.screenId)) {
        ctx.addIssue({ code: 'custom', path: ['panels', index, 'screenId'], message: 'Unknown screen' });
      }
    });
  });

export type PanelType = (typeof PANEL_TYPES)[number];
export type Breakpoint = (typeof BREAKPOINTS)[number];
export type LayoutItem = z.infer<typeof LayoutItemSchema>;
export type GridLayouts = z.infer<typeof GridLayoutsSchema>;
export type Cluster = z.infer<typeof ClusterSchema>;
export type Screen = z.infer<typeof ScreenSchema>;
export type Panel = z.infer<typeof PanelSchema>;
export type Workspace = z.infer<typeof WorkspaceSchema>;
