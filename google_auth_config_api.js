export default function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');

    if (req.method !== 'GET') {
        return res.status(405).json({ ok: false, error: 'Método não permitido.' });
    }

    // Lê o Client ID configurado nas Environment Variables da Vercel
    const googleClientId = process.env.GOOGLE_CLIENT_ID || '';

    return res.status(200).json({
        ok: true,
        googleClientId
    });
}