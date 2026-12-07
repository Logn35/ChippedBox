import { render } from 'solid-js/web';
import App from './App';
import './styles/tokens.css';
import './styles/legacy.css';
import './styles/page.css';
import './styles/ui.css';
render(() => <App />, document.getElementById('app')!);
