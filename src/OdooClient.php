<?php

class OdooClient
{
    private $url;
    private $db;
    private $username;
    private $password;
    private $uid;

    public function __construct($url, $db, $username, $password)
    {
        $this->url = rtrim($url, '/');
        $this->db = $db;
        $this->username = $username;
        $this->password = $password;
    }

    public function authenticate()
    {
        $response = $this->call('/xmlrpc/2/common', 'authenticate', [
            $this->db,
            $this->username,
            $this->password,
            []
        ]);

        if (!$response || !is_int($response)) {
            throw new Exception('Authentication failed');
        }

        $this->uid = $response;
        return $this->uid;
    }

    public function search($model, $domain = [], $fields = [], $limit = null, $offset = 0)
    {
        return $this->execute($model, 'search_read', [
            $domain,
            $fields,
            $offset,
            $limit
        ]);
    }

    public function create($model, $data)
    {
        return $this->execute($model, 'create', [$data]);
    }

    public function write($model, $id, $data)
    {
        return $this->execute($model, 'write', [[$id], $data]);
    }

    public function execute($model, $method, $args = [])
    {
        if (!$this->uid) {
            $this->authenticate();
        }

        return $this->call('/xmlrpc/2/object', 'execute_kw', [
            $this->db,
            $this->uid,
            $this->password,
            $model,
            $method,
            $args
        ]);
    }

    private function call($endpoint, $method, $args)
    {
        $url = $this->url . $endpoint;
        
        $request = xmlrpc_encode_request($method, $args, ['encoding' => 'UTF-8']);
        
        $context = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => 'Content-Type: text/xml',
                'content' => $request
            ]
        ]);

        $response = file_get_contents($url, false, $context);
        
        if ($response === false) {
            throw new Exception("Failed to connect to Odoo at $url");
        }

        return xmlrpc_decode($response);
    }
}
