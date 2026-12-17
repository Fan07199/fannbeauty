// 藍新金流（NewebPay）MPG 共用工具：加解密、簽章、組付款表單
//
// 需要的環境變數（Vercel 專案設定 → Environment Variables）：
//   NEWEBPAY_MERCHANT_ID — 藍新商店代號（例：MS1852126828）
//   NEWEBPAY_HASH_KEY    — 藍新 API 串接金鑰 HashKey（32 碼）
//   NEWEBPAY_HASH_IV     — 藍新 API 串接金鑰 HashIV（16 碼）
//   NEWEBPAY_STAGE       — 填 'test' 才會打藍新測試站，沒填就是正式站
// 三個金鑰都有填，而且後台「刷卡金流」選藍新，刷卡才會改走藍新；否則一律維持綠界。

const crypto = require('crypto');

const cfg = () => ({
    merchantId: (process.env.NEWEBPAY_MERCHANT_ID || '').trim(),
    hashKey: (process.env.NEWEBPAY_HASH_KEY || '').trim(),
    hashIv: (process.env.NEWEBPAY_HASH_IV || '').trim(),
    host: (process.env.NEWEBPAY_STAGE || '').trim().toLowerCase() === 'test'
        ? 'https://ccore.newebpay.com' : 'https://core.newebpay.com'
});

const configured = () => {
    const c = cfg();
    return !!(c.merchantId && c.hashKey.length === 32 && c.hashIv.length === 16);
};

const encrypt = (str, c = cfg()) => {
    const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(c.hashKey, 'utf8'), Buffer.from(c.hashIv, 'utf8'));
    return cipher.update(str, 'utf8', 'hex') + cipher.final('hex');
};

const decrypt = (hex, c = cfg()) => {
    const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(c.hashKey, 'utf8'), Buffer.from(c.hashIv, 'utf8'));
    decipher.setAutoPadding(false);
    let out = decipher.update(String(hex || ''), 'hex', 'utf8') + decipher.final('utf8');
    // 去掉 PKCS7 補位跟可能的空字元
    out = out.replace(/[\x00-\x20]+$/g, '');
    return out;
};

const sha = (tradeInfo, c = cfg()) =>
    crypto.createHash('sha256').update(`HashKey=${c.hashKey}&${tradeInfo}&HashIV=${c.hashIv}`).digest('hex').toUpperCase();

const toQuery = (obj) => Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');

// 解開藍新回傳（Notify / Return）的 TradeInfo；簽章不對就回 null
const parseResult = (body, c = cfg()) => {
    const tradeInfo = body && body.TradeInfo;
    if (!tradeInfo) return null;
    if (body.TradeSha && sha(tradeInfo, c) !== String(body.TradeSha).toUpperCase()) return null;
    const plain = decrypt(tradeInfo, c);
    try { return JSON.parse(plain); } catch (e) {
        // RespondType=String 的情況：a=1&b=2
        const o = {}; new URLSearchParams(plain).forEach((v, k) => { o[k] = v; });
        return { Status: o.Status, Message: o.Message, Result: o };
    }
};

// MerchantOrderNo 格式：<我們的訂單 tradeNo>_<時間碼>，每次付款都不重複；回來時用底線前面那段找訂單
const orderNoFor = (tradeNo) => `${String(tradeNo).slice(0, 22)}_${Date.now().toString(36).toUpperCase().slice(-7)}`;
const tradeNoOf = (merchantOrderNo) => String(merchantOrderNo || '').split('_')[0];

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const formHtml = ({ tradeNo, amount, itemDesc, email, siteUrl, customerName }) => {
    const c = cfg();
    const info = {
        MerchantID: c.merchantId,
        RespondType: 'JSON',
        TimeStamp: Math.floor(Date.now() / 1000),
        Version: '2.0',
        LangType: 'zh-tw',
        MerchantOrderNo: orderNoFor(tradeNo),
        Amt: Math.round(amount),
        ItemDesc: String(itemDesc || 'Fann.Beauty 選購訂單').replace(/[\r\n]+/g, ' ').slice(0, 50),
        ReturnURL: `${siteUrl}/api/newebpay-return`,
        NotifyURL: `${siteUrl}/api/newebpay-notify`,
        ClientBackURL: `${siteUrl}/?go=orders`,
        Email: email || '',
        EmailModify: 1,
        LoginType: 0,
        CREDIT: 1,
        APPLEPAY: 1 // 藍新 Apple Pay（幕前支付）：只有 iPhone／iPad／Mac 的 Safari 會看到
    };
    const tradeInfo = encrypt(toQuery(info), c);
    const fields = { MerchantID: c.merchantId, TradeInfo: tradeInfo, TradeSha: sha(tradeInfo, c), Version: '2.0' };
    const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(v)}">`).join('\n');
    return `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>正在前往付款頁面...</title></head>
<body>
<p style="font-family:sans-serif;text-align:center;margin-top:3em;">正在前往付款頁面，請稍候 ${escapeHtml(customerName || '')}...</p>
<form id="nwpForm" method="post" action="${c.host}/MPG/mpg_gateway">
${inputs}
</form>
<script>document.getElementById('nwpForm').submit();</script>
</body>
</html>`;
};

module.exports = { cfg, configured, encrypt, decrypt, sha, parseResult, tradeNoOf, orderNoFor, formHtml };
