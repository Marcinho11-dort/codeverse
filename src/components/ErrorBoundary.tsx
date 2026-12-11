import { Component, type ReactNode } from 'react';

interface Props { label: string; children: ReactNode }
interface State { error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error) { console.error(`[CODEVERSE] ${this.props.label} crashed:`, error); }
  render() {
    if (!this.state.error) return this.props.children;
    const webgl = /webgl|context/i.test(this.state.error.message);
    return (
      <div className="crash">
        <h3>{this.props.label}: ошибка отображения</h3>
        <p>{webgl ? 'Браузеру не удалось создать контекст WebGL. Включите аппаратное ускорение или попробуйте другой браузер.' : this.state.error.message}</p>
        <button className="btn" onClick={() => this.setState({ error: null })}>Попробовать снова</button>
      </div>
    );
  }
}
