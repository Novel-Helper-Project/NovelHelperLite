import chart from '../../../andrea-novel-helper/node_modules/chart.js/dist/chart.umd.js?raw';
import adapter from '../../../andrea-novel-helper/node_modules/chartjs-adapter-date-fns/dist/chartjs-adapter-date-fns.bundle.js?raw';

export function timeStatsAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const text = path === '/node_modules/chart.js/dist/chart.umd.js' ? chart :
    path === '/node_modules/chartjs-adapter-date-fns/dist/chartjs-adapter-date-fns.bundle.js' ? adapter : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: 'text/javascript' };
}
