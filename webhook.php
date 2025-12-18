<?php

header('Content-Type: application/json');

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/src/OdooClient.php';
require_once __DIR__ . '/src/LeadSyncService.php';
require_once __DIR__ . '/src/Logger.php';

$config = require __DIR__ . '/config/config.php';
$logger = new Logger();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    $logger->warning('Method not allowed', ['method' => $_SERVER['REQUEST_METHOD']]);
    http_response_code(405);
    echo json_encode(['status' => 'error', 'message' => 'Method not allowed']);
    exit;
}

$input = file_get_contents('php://input');
$payload = json_decode($input, true);

if (!$payload) {
    $logger->error('Invalid JSON received', ['input' => substr($input, 0, 200)]);
    http_response_code(400);
    echo json_encode(['status' => 'error', 'message' => 'Invalid JSON']);
    exit;
}

$token = $payload['token'] ?? null;

if ($token !== $config['webhook_token']) {
    $logger->warning('Invalid token attempt');
    http_response_code(401);
    echo json_encode(['status' => 'error', 'message' => 'invalid token']);
    exit;
}

$leads = $payload['leads'] ?? [];

if (empty($leads)) {
    $logger->warning('No leads provided in payload');
    http_response_code(400);
    echo json_encode(['status' => 'error', 'message' => 'No leads provided']);
    exit;
}

$logger->info('Processing leads batch', ['count' => count($leads)]);

try {
    $odoo = new OdooClient(
        $config['odoo']['url'],
        $config['odoo']['db'],
        $config['odoo']['username'],
        $config['odoo']['password']
    );

    $service = new LeadSyncService($odoo);
    $results = $service->processLeads($leads);

    $hasErrors = false;
    $errorCount = 0;
    $successCount = 0;
    
    foreach ($results as $result) {
        if ($result['status'] === 'error') {
            $hasErrors = true;
            $errorCount++;
        } else {
            $successCount++;
        }
    }

    $logger->info('Batch completed', [
        'total' => count($results),
        'success' => $successCount,
        'errors' => $errorCount
    ]);

    echo json_encode([
        'status' => $hasErrors ? 'error' : 'ok',
        'results' => $results
    ]);
} catch (Exception $e) {
    $logger->error('Fatal error processing leads', [
        'error' => $e->getMessage(),
        'trace' => $e->getTraceAsString()
    ]);
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => $e->getMessage()
    ]);
}
