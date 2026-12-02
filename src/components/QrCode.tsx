import {useMemo} from 'react';
import {encode} from 'uqr';
import {t} from '../i18n';

/** QR code drawn as SVG with the app icon in the middle (high error correction keeps it scannable). */
export function QrCode({value, size = 240, logo = true}: {value: string; size?: number; logo?: boolean}) {
  const {path, count} = useMemo(() => {
    const qr = encode(value, {ecc: logo ? 'H' : 'M', border: 0});
    const n = qr.size;
    const hole = logo ? Math.ceil(n * 0.24) | 1 : 0;
    const start = (n - hole) / 2;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!qr.data[y][x]) continue;
        if (hole && x >= start - 0.5 && x < start + hole - 0.5 && y >= start - 0.5 && y < start + hole - 0.5) continue;
        d += `M${x} ${y}h1v1h-1z`;
      }
    }
    return {path: d, count: n};
  }, [value, logo]);
  const pad = 2;
  const box = count + pad * 2;
  const logoSize = count * 0.22;
  return (
    <svg className="qr" width={size} height={size} viewBox={`${-pad} ${-pad} ${box} ${box}`} role="img" aria-label={t('Mã QR cài CashKeeper')} shapeRendering="crispEdges">
      <rect x={-pad} y={-pad} width={box} height={box} rx={2} fill="#fff" />
      <path d={path} fill="#0B0B0D" />
      {logo && <image href="/icons/app-192.png" x={(count - logoSize) / 2} y={(count - logoSize) / 2} width={logoSize} height={logoSize} />}
    </svg>
  );
}
