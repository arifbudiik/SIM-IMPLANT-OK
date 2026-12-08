import admin from 'firebase-admin';

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { title, body } = req.body;
    const db = admin.firestore();
    const snap = await db.collection('fcm_tokens').get();

    if (snap.empty) {
      return res.status(200).json({ message: 'Belum ada perangkat terdaftar' });
    }

    const tokens = snap.docs.map((doc) => doc.id);
    const response = await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: title || '⚠️ Stok Implan Menipis!',
        body: body || 'Ada implan yang menyentuh batas minimal.'
      }
    });

    // Hapus token yang sudah tidak valid
    const invalidTokens = [];
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        invalidTokens.push(tokens[idx]);
      }
    });

    if (invalidTokens.length > 0) {
      const batch = db.batch();
      invalidTokens.forEach((t) => batch.delete(db.collection('fcm_tokens').doc(t)));
      await batch.commit();
    }

    return res.status(200).json({
      success: response.successCount,
      failure: response.failureCount
    });
  } catch (error) {
    console.error('Push error:', error);
    return res.status(500).json({ error: error.message });
  }
}
