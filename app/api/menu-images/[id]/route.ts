import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';

export const runtime = 'nodejs';

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = params.id?.trim();
    if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      return NextResponse.json({ error: 'Invalid image ID.' }, { status: 400 });
    }

    const db = getAdminDb();
    const doc = await db.collection('menuImages').doc(id).get();
    if (!doc.exists) {
      return NextResponse.json({ error: 'Image not found.' }, { status: 404 });
    }

    const data = doc.data() ?? {};
    const dataBase64 = typeof data.dataBase64 === 'string' ? data.dataBase64 : '';
    const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'image/webp';

    if (!dataBase64) {
      return NextResponse.json({ error: 'Image data missing.' }, { status: 404 });
    }

    const buffer = Buffer.from(dataBase64, 'base64');

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'public, max-age=86400, immutable',
      },
    });
  } catch (err) {
    console.error('[MenuImages] GET error:', err);
    return NextResponse.json({ error: 'Unable to load image.' }, { status: 500 });
  }
}
