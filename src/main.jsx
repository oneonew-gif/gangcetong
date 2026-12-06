import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './usage-tour.css';

const container = document.getElementById('root');
/* 首屏骨架由 index.html 输出，挂载时原地替换，内容一致所以不产生布局位移 */
container.replaceChildren();
createRoot(container).render(<App />);
