import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { generateUniqueTruckCode } from '@/lib/truck-code';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const db = getAdminDb();
    const truckRef = db.collection('trucks').doc(session.truckId!);
    const truckDoc = await truckRef.get();

    if (!truckDoc.exists) {
      return NextResponse.json({ error: 'Truck not found.' }, { status: 404 });
    }

    const data = truckDoc.data()!;
    let truckCode = typeof data.truckCode === 'string' ? data.truckCode.trim() : '';

    if (!truckCode) {
      truckCode = await generateUniqueTruckCode(db);
      await truckRef.update({ truckCode });
    }

    return NextResponse.json({
      id: truckDoc.id,
      name: String(data.name || 'BandiGo Truck'),
      truckCode,
      isOnline: Boolean(data.isOnline ?? false),
      upiId: typeof data.upiId === 'string' ? data.upiId : null,
      upiPayeeName: typeof data.upiPayeeName === 'string' ? data.upiPayeeName : null,
      upiEnabled: Boolean(data.upiEnabled ?? false),
    });
  } catch (error) {
    console.error('owner truck GET error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to load truck details.' }, { status: 500 });
  }
}
