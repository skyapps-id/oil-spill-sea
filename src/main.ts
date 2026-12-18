import { mount } from 'svelte';
import 'leaflet/dist/leaflet.css';
import './app.css';
import App from './App.svelte';

const target = document.getElementById('app')!;
// #app berisi teks statis untuk mesin pencari (lihat index.html); aplikasi menggantikannya.
target.replaceChildren();
const app = mount(App, { target });

export default app;
