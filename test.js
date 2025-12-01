import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const serverProcess = spawn('node', [join(__dirname, 'index.js')], {
  stdio: ['pipe', 'pipe', 'pipe']
});

let requestId = 0;

function sendRequest(method, params = {}) {
  const id = ++requestId;
  const request = {
    jsonrpc: '2.0',
    id,
    method,
    params
  };
  
  console.log(`[TEST] Sending: ${method}`);
  serverProcess.stdin.write(JSON.stringify(request) + '\n');
  return id;
}

let buffer = '';
serverProcess.stdout.on('data', (data) => {
  buffer += data.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop() || '';
  
  for (const line of lines) {
    if (line.trim()) {
      try {
        const response = JSON.parse(line);
        console.log(`[RESPONSE]`, JSON.stringify(response, null, 2));
      } catch (e) {
        console.log(`[RAW]`, line);
      }
    }
  }
});

serverProcess.stderr.on('data', (data) => {
  console.error(`[ERROR]`, data.toString());
});

serverProcess.on('exit', (code) => {
  console.log(`[EXIT] Server exited with code ${code}`);
  process.exit(code);
});

// Wait a bit for server to initialize, then test
setTimeout(() => {
  console.log('\n=== Testing MCP Server ===\n');
  
  // Test 1: Initialize
  console.log('Test 1: Initialize');
  sendRequest('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: {
      name: 'test-client',
      version: '1.0.0'
    }
  });
  
  // Test 2: List tools
  setTimeout(() => {
    console.log('\nTest 2: List tools');
    sendRequest('tools/list');
  }, 500);
  
  // Test 3: Call hello tool
  setTimeout(() => {
    console.log('\nTest 3: Call hello tool');
    sendRequest('tools/call', {
      name: 'hello',
      arguments: {}
    });
  }, 1000);
  
  // Exit after tests
  setTimeout(() => {
    console.log('\n=== Tests complete ===');
    serverProcess.kill();
  }, 2000);
}, 100);

