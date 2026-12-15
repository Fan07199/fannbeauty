// Vercel Serverless Function: POST /api/newebpay-notify
// 藍新付款完成後，藍新主機會在背景呼叫這支（NotifyURL），通知付款結果。
// 驗證簽章、解開 TradeInfo 後，付款成功就把對應訂單標成「已結單（已付款）」，
// 欄位跟綠界刷卡共用（ecpayPaidAt 等），後台和客人看到的狀態都一樣。

const admin = require('firebase-admin');
const newebpay = require('./_newebpay');

if (!admin.apps.length) {
    admin.initializeApp({
        credential: admin.credential.cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
        })
    });
}

const APP_ID = 'fann-beauty-production-v1';

module.exports = async function handler(req, res) {
    if (req.method !== 'POST') { res.status(405).send('Method Not Allowed'); return; }
    try {
        if (!newebpay.configured()) { console.error('newebpay-notify: 金鑰未設定'); res.status(200).send('0|NOT_CONFIGURED'); return; }
        const data = newebpay.parseResult(req.body || {});
        if (!data) { console.error('newebpay-notify: 簽章驗證失敗或資料錯誤'); res.status(200).send('0|CheckValue Error'); return; }
        const r = data.Result || {};
        const tradeNo = newebpay.tradeNoOf(r.MerchantOrderNo);
        if (String(data.Status) !== 'SUCCESS') {
            console.log('newebpay-notify: 付款未成功', { status: data.Status, message: data.Message, merchantOrderNo: r.MerchantOrderNo });
            res.status(200).send('1|OK'); return;
        }
        if (!tradeNo) { res.status(200).send('0|Missing order'); return; }
        const db = admin.firestore();
        const snap = await db.collection(`artifacts/${APP_ID}/public/data/orders`).where('ecpayTradeNo', '==', tradeNo).get();
        if (snap.empty) { console.error('newebpay-notify: 找不到對應訂單', tradeNo); res.status(200).send('1|OK'); return; }
        const batch = db.batch();
        snap.forEach(doc => {
            batch.set(doc.ref, {
                status: 'completed',
                paymentMethod: 'credit_card',
                ecpayPaidAt: new Date().toISOString(),
                ecpayTradeAmt: r.Amt != null ? String(r.Amt) : null,
                payProvider: 'newebpay',
                newebpayTradeNo: r.TradeNo || null,
                ecpayPayNo: r.MerchantOrderNo || null
            }, { merge: true });
        });
        await batch.commit();
        console.log('newebpay-notify: 付款成功', { tradeNo, amt: r.Amt, newebpayTradeNo: r.TradeNo });
        res.status(200).send('1|OK');
    } catch (err) {
        console.error('newebpay-notify error:', err);
        res.status(200).send('0|Server Error');
    }
};
