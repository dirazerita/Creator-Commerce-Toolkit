import { Component, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
          <p className="font-semibold">Halaman ini mengalami kesalahan tampilan.</p>
          <p className="mt-1 text-rose-800">{this.state.error.message}</p>
          <button type="button" className="mt-3 rounded-lg bg-white px-3 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200" onClick={() => this.setState({ error: null })}>
            Coba lagi
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
