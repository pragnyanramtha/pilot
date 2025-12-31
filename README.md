# Groq Browser Agent

An AI-powered Chrome extension that automates browser actions using the Groq API.

## Features

- 🤖 **AI-Powered Automation**: Uses Groq's fast LLMs to understand and execute tasks
- 🎯 **Smart Element Detection**: Automatically identifies interactive elements on web pages
- 💬 **Chat Interface**: Natural language task input through a modern sidebar
- 🎨 **Beautiful UI**: Clean, modern design with dark mode support
- ⚡ **Real-time Feedback**: See each step as the agent performs actions

## Setup

### Prerequisites

- Node.js 18+
- pnpm (recommended) or npm
- A Groq API key from [console.groq.com](https://console.groq.com/keys)

### Installation

1. Clone this repository and navigate to the project folder:
   ```bash
   cd groq-browser-agent
   ```

2. Install dependencies:
   ```bash
   pnpm install
   # or
   npm install
   ```

3. Build the extension:
   ```bash
   pnpm build
   # or
   npm run build
   ```

4. Load the extension in Chrome:
   - Open `chrome://extensions`
   - Enable "Developer mode"
   - Click "Load unpacked"
   - Select the `dist` folder

5. Configure your API key:
   - Click the extension icon to open the sidebar
   - Go to Settings
   - Enter your Groq API key

## Usage

1. Navigate to any website
2. Click the extension icon to open the sidebar
3. Type what you want the agent to do, for example:
   - "Search Google for latest news about AI"
   - "Click the login button"
   - "Fill in the search box with 'hello world' and press Enter"
   - "Scroll down and find the pricing section"

4. Watch as the agent analyzes the page and performs actions

## Development

Run in development mode with hot reload:
```bash
pnpm dev
```

Build for production:
```bash
pnpm build
```

## Architecture

- **Background Service Worker**: Orchestrates the AI agent and browser automation
- **Side Panel UI**: React-based chat interface
- **Browser Page Controller**: Handles DOM interaction via Chrome Debugger Protocol
- **AI Agent**: Uses Groq LLMs to decide actions based on page state

## Supported Actions

- Click elements
- Type text into inputs
- Navigate to URLs
- Search Google
- Scroll pages
- Go back in history
- Press keyboard keys
- Select dropdown options

## Models

The extension supports multiple Groq models:
- Llama 3.3 70B (recommended)
- Llama 3.1 70B
- Llama 3.1 8B (faster)
- Mixtral 8x7B
- Gemma 2 9B

## License

MIT
