export default function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  return res.status(200).json({
    status: 'ok',
    runtime: 'vercel-serverless',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}
