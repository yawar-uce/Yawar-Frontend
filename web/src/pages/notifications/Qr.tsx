import { encode } from 'uqr';
import './qr.css';

/** The quiet zone a reader needs around the code, in modules. */
const BORDER = 4;

/** A text as a QR code. Dark on light in both themes, because many readers need it. A chunk of its own, with its encoder. */
export default function Qr({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: BORDER });
  const dark = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={dark} fill="#000" />
    </svg>
  );
}
