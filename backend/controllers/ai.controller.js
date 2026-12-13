import * as ai from '../services/ai.service.js';

export const getAIHealth = (_req, res) => {
    const configuration = ai.getAIConfiguration()
    res.status(200).json(configuration)
}

export const getResult = async (req, res) => {
    try {
        const { prompt } = req.query;
        if (typeof prompt !== 'string' || !prompt.trim()) {
            return res.status(400).json({ error: 'Prompt is required' });
        }
        const result = await ai.generateResult(prompt);
        res.status(200).json(JSON.parse(result));
    } catch (error) {
        res.status(error.status || 502).json({
            error: error.message || 'Gemini generation failed',
            code: error.code || 'AI_REQUEST_FAILED'
        });
    }
}