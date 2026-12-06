# Multi-Market Setup Terminal

Supports Binance USDⓈ-M crypto perpetual markets, Hyperliquid XAUUSD gold, and Forex pairs via the public biquote market-data API.

## Forex pairs

The search field and market selector include major and cross pairs such as EURUSD, GBPUSD, USDJPY, USDCHF, USDCAD, AUDUSD, NZDUSD, EURJPY, GBPJPY, AUDCAD, AUDJPY, EURGBP and others. The app also attempts to refresh the Forex symbol catalogue from the provider. The common-pair list remains available if that catalogue is unavailable. `GPUSD` is normalised to `GBPUSD`.

Forex candles are loaded from `https://biquote.io/api/{SYMBOL}/ohlc` for the selected timeframe, and live mid-price quotes are refreshed from `https://biquote.io/api/{SYMBOL}`. The provider documents public browser CORS access and no API key requirement. Quotes marked stale/closed are not used to trigger simulated entries. Forex data is a third-party feed and may differ from your broker's bid/ask prices and execution.

## Run

Open the folder in VS Code and run `index.html` with Live Server (or another local HTTP server). Internet access is required for all market feeds and the Lightweight Charts library.

## Market data sources

- Crypto: Binance USDⓈ-M Futures REST + WebSocket public endpoints.
- Gold: Hyperliquid `xyz:GOLD` reference feed.
- Forex: biquote public REST market data.

## Important

This is a charting and paper-simulation dashboard only. It does not place orders, connect to your broker, or guarantee signal accuracy. Forex spreads, commissions, slippage, leverage, contract specifications and lot sizing vary by broker. Confirm position size and risk with your own broker before trading.
