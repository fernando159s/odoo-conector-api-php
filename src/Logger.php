<?php

class Logger
{
    private $logFile;

    public function __construct($logFile = null)
    {
        $this->logFile = $logFile ?: __DIR__ . '/logs/webhook.log';
        $logDir = dirname($this->logFile);
        if (!is_dir($logDir)) {
            mkdir($logDir, 0755, true);
        }
    }

    public function log($message, $level = 'INFO', $data = null)
    {
        $timestamp = date('Y-m-d H:i:s');
        $line = "[$timestamp] [$level] $message";
        
        if ($data !== null) {
            $line .= ' | ' . json_encode($data, JSON_UNESCAPED_UNICODE);
        }
        
        $line .= PHP_EOL;
        
        file_put_contents($this->logFile, $line, FILE_APPEND | LOCK_EX);
    }

    public function info($message, $data = null)
    {
        $this->log($message, 'INFO', $data);
    }

    public function error($message, $data = null)
    {
        $this->log($message, 'ERROR', $data);
    }

    public function warning($message, $data = null)
    {
        $this->log($message, 'WARNING', $data);
    }
}
