#!/bin/bash

# Inventory Management System Startup Script
# This script starts both the backend API and frontend web server

echo "🚀 Starting Inventory Management System..."
echo "=========================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to check if a port is in use
check_port() {
    local port=$1
    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null ; then
        return 0
    else
        return 1
    fi
}

# Function to wait for service to be ready
wait_for_service() {
    local url=$1
    local service_name=$2
    local max_attempts=30
    local attempt=1

    echo -e "${YELLOW}Waiting for $service_name to be ready...${NC}"
    
    while [ $attempt -le $max_attempts ]; do
        if curl -s "$url" > /dev/null 2>&1; then
            echo -e "${GREEN}✓ $service_name is ready!${NC}"
            return 0
        fi
        
        echo -n "."
        sleep 2
        attempt=$((attempt + 1))
    done
    
    echo -e "${RED}✗ $service_name failed to start within expected time${NC}"
    return 1
}

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    echo -e "${RED}✗ Node.js is not installed. Please install Node.js 16+ and try again.${NC}"
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo -e "${RED}✗ npm is not installed. Please install npm and try again.${NC}"
    exit 1
fi

# Check Node.js version
NODE_VERSION=$(node --version | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 16 ]; then
    echo -e "${RED}✗ Node.js version 16+ is required. Current version: $(node --version)${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Node.js $(node --version) detected${NC}"

# Check if backend dependencies are installed
if [ ! -d "node_modules" ]; then
    echo -e "${YELLOW}Installing backend dependencies...${NC}"
    npm install
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗ Failed to install backend dependencies${NC}"
        exit 1
    fi
fi

# Check if frontend dependencies are installed
if [ ! -d "frontend/node_modules" ]; then
    echo -e "${YELLOW}Installing frontend dependencies...${NC}"
    cd frontend && npm install && cd ..
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗ Failed to install frontend dependencies${NC}"
        exit 1
    fi
fi

# Check if ports are available
if check_port 3000; then
    echo -e "${RED}✗ Port 3000 is already in use. Please stop the service using port 3000 and try again.${NC}"
    exit 1
fi

if check_port 3001; then
    echo -e "${RED}✗ Port 3001 is already in use. Please stop the service using port 3001 and try again.${NC}"
    exit 1
fi

# Check if PostgreSQL is running (optional check)
if command -v pg_isready &> /dev/null; then
    if ! pg_isready -h localhost -p 5432 > /dev/null 2>&1; then
        echo -e "${YELLOW}⚠ PostgreSQL doesn't seem to be running on localhost:5432${NC}"
        echo -e "${YELLOW}  Make sure your database is running and configured correctly${NC}"
    else
        echo -e "${GREEN}✓ PostgreSQL is running${NC}"
    fi
fi

# Create log directory
mkdir -p logs

echo ""
echo -e "${BLUE}Starting services...${NC}"
echo "===================="

# Start backend API server
echo -e "${YELLOW}Starting Backend API Server (Port 3000)...${NC}"
npm run dev > logs/backend.log 2>&1 &
BACKEND_PID=$!

# Wait a moment for backend to start
sleep 3

# Check if backend started successfully
if ! kill -0 $BACKEND_PID 2>/dev/null; then
    echo -e "${RED}✗ Backend failed to start. Check logs/backend.log for details.${NC}"
    exit 1
fi

# Wait for backend to be ready
if ! wait_for_service "http://localhost:3000/health" "Backend API"; then
    echo -e "${RED}✗ Backend API is not responding${NC}"
    kill $BACKEND_PID 2>/dev/null
    exit 1
fi

# Start frontend development server
echo -e "${YELLOW}Starting Frontend Web Server (Port 3001)...${NC}"
cd frontend && npm run dev > ../logs/frontend.log 2>&1 &
FRONTEND_PID=$!
cd ..

# Wait a moment for frontend to start
sleep 3

# Check if frontend started successfully
if ! kill -0 $FRONTEND_PID 2>/dev/null; then
    echo -e "${RED}✗ Frontend failed to start. Check logs/frontend.log for details.${NC}"
    kill $BACKEND_PID 2>/dev/null
    exit 1
fi

# Wait for frontend to be ready
if ! wait_for_service "http://localhost:3001" "Frontend Web Server"; then
    echo -e "${RED}✗ Frontend web server is not responding${NC}"
    kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
    exit 1
fi

echo ""
echo -e "${GREEN}🎉 Inventory Management System is now running!${NC}"
echo "=============================================="
echo ""
echo -e "${BLUE}📊 Backend API:${NC}      http://localhost:3000"
echo -e "${BLUE}🌐 Frontend Web App:${NC} http://localhost:3001"
echo -e "${BLUE}📋 API Documentation:${NC} http://localhost:3000/api/docs"
echo -e "${BLUE}❤️  Health Check:${NC}    http://localhost:3000/health"
echo ""
echo -e "${YELLOW}📝 Logs:${NC}"
echo "   Backend:  logs/backend.log"
echo "   Frontend: logs/frontend.log"
echo ""
echo -e "${YELLOW}🛑 To stop the system:${NC}"
echo "   Press Ctrl+C or run: kill $BACKEND_PID $FRONTEND_PID"
echo ""

# Save PIDs for cleanup
echo $BACKEND_PID > logs/backend.pid
echo $FRONTEND_PID > logs/frontend.pid

# Function to cleanup on exit
cleanup() {
    echo ""
    echo -e "${YELLOW}🛑 Shutting down Inventory Management System...${NC}"
    
    if [ -f logs/backend.pid ]; then
        BACKEND_PID=$(cat logs/backend.pid)
        kill $BACKEND_PID 2>/dev/null
        echo -e "${GREEN}✓ Backend API stopped${NC}"
        rm -f logs/backend.pid
    fi
    
    if [ -f logs/frontend.pid ]; then
        FRONTEND_PID=$(cat logs/frontend.pid)
        kill $FRONTEND_PID 2>/dev/null
        echo -e "${GREEN}✓ Frontend Web Server stopped${NC}"
        rm -f logs/frontend.pid
    fi
    
    echo -e "${GREEN}👋 Goodbye!${NC}"
    exit 0
}

# Set up signal handlers
trap cleanup SIGINT SIGTERM

# Keep script running and monitor processes
while true; do
    # Check if backend is still running
    if ! kill -0 $BACKEND_PID 2>/dev/null; then
        echo -e "${RED}✗ Backend process died unexpectedly${NC}"
        kill $FRONTEND_PID 2>/dev/null
        exit 1
    fi
    
    # Check if frontend is still running
    if ! kill -0 $FRONTEND_PID 2>/dev/null; then
        echo -e "${RED}✗ Frontend process died unexpectedly${NC}"
        kill $BACKEND_PID 2>/dev/null
        exit 1
    fi
    
    sleep 5
done
