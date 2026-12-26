import { ImageResponse } from 'next/og';

export const size = { width: 192, height: 192 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(<div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center',
    justifyContent: 'center', background: '#15393b', color: '#ffffff', fontSize: 52, fontWeight: 700 }}>ERP</div>, size);
}
