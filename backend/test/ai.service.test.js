import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeResponse } from '../services/ai.service.js';

const reactFileTree = {
    'package.json': {
        file: {
            contents: JSON.stringify({
                scripts: { dev: 'vite --host 0.0.0.0' },
                dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', vite: '^6.0.0' }
            })
        }
    },
    'index.html': { file: { contents: '<div id="root"></div>' } },
    'src/main.jsx': { file: { contents: 'import React from "react";' } },
    'src/App.jsx': { file: { contents: 'export default function App() { return <main>Todo</main>; }' } }
};

test('normalizes a JSON response wrapped in a Markdown fence', () => {
    const response = normalizeResponse(
        `\`\`\`json\n${JSON.stringify({ text: 'Todo app generated', fileTree: reactFileTree })}\n\`\`\``,
        'Generate a React Todo application'
    );

    assert.deepEqual(Object.keys(response.fileTree), Object.keys(reactFileTree));
    assert.equal(response.fileTree['package.json'].file.contents, reactFileTree['package.json'].file.contents);
});

test('extracts named files from Markdown code fences', () => {
    const markdown = [
        '### package.json',
        '```json',
        reactFileTree['package.json'].file.contents,
        '```',
        '### index.html',
        '```html',
        reactFileTree['index.html'].file.contents,
        '```',
        '### src/main.jsx',
        '```jsx',
        reactFileTree['src/main.jsx'].file.contents,
        '```',
        '### src/App.jsx',
        '```jsx',
        reactFileTree['src/App.jsx'].file.contents,
        '```'
    ].join('\n');

    const response = normalizeResponse(markdown, 'Generate a React Todo application');
    assert.deepEqual(Object.keys(response.fileTree), Object.keys(reactFileTree));
});

test('rejects generated projects without package.json', () => {
    assert.throws(
        () => normalizeResponse(JSON.stringify({
            text: 'Incomplete project',
            fileTree: { 'src/App.jsx': { file: { contents: 'export default function App() {}' } } }
        }), 'Generate a React Todo application'),
        error => error.code === 'AI_MISSING_PACKAGE_JSON'
    );
});

test('rejects React projects missing their entry files or dependencies', () => {
    const incompleteTree = {
        'package.json': { file: { contents: JSON.stringify({ scripts: { dev: 'vite' } }) } },
        'index.html': { file: { contents: '<div id="root"></div>' } },
        'src/App.jsx': { file: { contents: 'export default function App() {}' } }
    };

    assert.throws(
        () => normalizeResponse(JSON.stringify({ text: '', fileTree: incompleteTree }), 'Generate a React Todo application'),
        error => error.code === 'AI_INCOMPLETE_REACT_PROJECT'
    );
});
