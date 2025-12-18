<?php

class LeadSyncService
{
    private $odoo;

    public function __construct(OdooClient $odoo)
    {
        $this->odoo = $odoo;
    }

    private function normalize($text)
    {
        if (!$text) return '';
        $text = mb_strtolower($text, 'UTF-8');
        // Eliminar tildes y caracteres especiales
        $text = str_replace(
            ['á','é','í','ó','ú','ñ','Á','É','Í','Ó','Ú','Ñ','ü','Ü'],
            ['a','e','i','o','u','n','a','e','i','o','u','n','u','u'],
            $text
        );
        // Eliminar puntuación y caracteres especiales excepto espacios
        $text = preg_replace('/[^a-z0-9\s]/', '', $text);
        // Normalizar espacios múltiples a uno solo
        $text = preg_replace('/\s+/', ' ', $text);
        return trim($text);
    }

    private function formatMetaInfoToHtml($metaInfo)
    {
        if (!$metaInfo || trim($metaInfo) === '') {
            return '';
        }

        // Corregir problemas de encoding UTF-8 doble codificación
        if (strpos($metaInfo, 'Ã') !== false || strpos($metaInfo, 'Â') !== false) {
            $metaInfo = mb_convert_encoding($metaInfo, 'UTF-8', 'ISO-8859-1');
        }
        
        // Asegurar UTF-8 válido
        $metaInfo = mb_convert_encoding($metaInfo, 'UTF-8', 'UTF-8');

        $fields = explode('|', $metaInfo);
        
        $html = '<div style="font-size: 11px; line-height: 1.3;">';
        $html .= '<table style="width: 100%; border-collapse: collapse; font-size: 11px;">';
        $html .= '<tbody>';

        foreach ($fields as $field) {
            $parts = explode(':', $field, 2);
            if (count($parts) === 2) {
                $key = trim($parts[0]);
                $value = trim($parts[1]);

                if ($key === '' || $value === '') {
                    continue;
                }

                // Formatear el nombre del campo
                $key = str_replace('_', ' ', $key);
                $key = ucwords($key);

                // Formatear el valor
                $value = str_replace('_', ' ', $value);
                
                $html .= '<tr style="border-bottom: 1px solid rgba(0,0,0,0.08);">';
                $html .= '<td style="padding: 3px 6px; font-weight: 600; opacity: 0.7; width: 35%;">' . htmlspecialchars($key, ENT_QUOTES, 'UTF-8') . '</td>';
                $html .= '<td style="padding: 3px 6px;">' . htmlspecialchars($value, ENT_QUOTES, 'UTF-8') . '</td>';
                $html .= '</tr>';
            }
        }

        $html .= '</tbody>';
        $html .= '</table>';
        $html .= '</div>';

        return $html;
    }

    public function processLeads($leads)
    {
        $logger = new Logger();
        $logger->info('=== INICIO DE BATCH ===', ['total_leads' => count($leads)]);
        
        $results = [];

        foreach ($leads as $lead) {
            $results[] = $this->processLead($lead);
        }

        $logger->info('=== FIN DE BATCH ===', [
            'total_procesados' => count($results),
            'exitosos' => count(array_filter($results, function($r) { return $r['status'] === 'ok'; })),
            'errores' => count(array_filter($results, function($r) { return $r['status'] === 'error'; }))
        ]);

        return $results;
    }

    private function processLead($data)
    {
        $logger = new Logger();
        try {
            $contactId = $this->deduplicateContact($data);
            $campaignId = $this->getOrCreateUtmCampaign($data['utm_campaign'] ?? null);
            $sourceId = $this->getOrCreateUtmSource($data['source'] ?? null);
            $mediumId = $this->getOrCreateUtmMedium($data['medium'] ?? null);

            $result = $this->deduplicateLead($data, $contactId, $campaignId, $sourceId, $mediumId);

            $logger->info('Lead procesado exitosamente', [
                'row_id' => $data['row_id'] ?? null,
                'lead_id' => $result['lead_id'],
                'contact_id' => $contactId,
                'action' => $result['action'],
                'email' => $data['email'] ?? 'N/A',
                'phone' => $data['phone'] ?? 'N/A'
            ]);

            return [
                'row_id' => $data['row_id'] ?? null,
                'status' => 'ok',
                'action' => $result['action'],
                'lead_id' => $result['lead_id'],
                'contact_id' => $contactId
            ];
        } catch (Exception $e) {
            $logger->error('Error procesando lead', [
                'error' => $e->getMessage(),
                'data' => $data
            ]);
            return [
                'row_id' => $data['row_id'] ?? null,
                'status' => 'error',
                'message' => $e->getMessage()
            ];
        }
    }

    private function deduplicateContact($data)
    {
        $email = $this->normalize($data['email'] ?? null);
        $phone = $data['phone'] ?? null;
        $name = $data['contacto'] ?? 'Unknown';

        $domain = [];

        if ($email && $phone) {
            $domain = [['email', 'ilike', $email], ['phone', '=', $phone]];
            $contacts = $this->odoo->search('res.partner', $domain, ['id']);
            if (!empty($contacts)) {
                return $contacts[0]['id'];
            }
        }

        if ($email) {
            $domain = [['email', 'ilike', $email]];
            $contacts = $this->odoo->search('res.partner', $domain, ['id']);
            if (!empty($contacts)) {
                return $contacts[0]['id'];
            }
        }

        if ($phone) {
            $domain = [['phone', '=', $phone]];
            $contacts = $this->odoo->search('res.partner', $domain, ['id']);
            if (!empty($contacts)) {
                return $contacts[0]['id'];
            }
        }

        return $this->odoo->create('res.partner', [
            'name' => $name,
            'email' => $email,
            'phone' => $phone,
            'company_type' => 'person'
        ]);
    }

    private function getOrCreateUtmCampaign($name)
    {
        if (!$name) {
            return false;
        }

        $records = $this->odoo->search('utm.campaign', [['name', 'ilike', $name]], ['id']);
        
        if (!empty($records)) {
            return $records[0]['id'];
        }

        return $this->odoo->create('utm.campaign', ['name' => $name]);
    }

    private function getOrCreateUtmSource($name)
    {
        if (!$name) {
            return false;
        }

        $records = $this->odoo->search('utm.source', [['name', 'ilike', $name]], ['id']);
        
        if (!empty($records)) {
            return $records[0]['id'];
        }

        return $this->odoo->create('utm.source', ['name' => $name]);
    }

    private function getOrCreateUtmMedium($name)
    {
        if (!$name) {
            return false;
        }

        $records = $this->odoo->search('utm.medium', [['name', 'ilike', $name]], ['id']);
        
        if (!empty($records)) {
            return $records[0]['id'];
        }

        return $this->odoo->create('utm.medium', ['name' => $name]);
    }

    private function deduplicateLead($data, $contactId, $campaignId, $sourceId, $mediumId)
    {
        $fbLeadId = $data['facebook_lead_id'] ?? $data['reference'] ?? null;
        $formulario = $data['formulario'] ?? null;
        $campaignName = $data['utm_campaign'] ?? 'Unknown Campaign';

        if ($fbLeadId) {
            $leads = $this->odoo->search('crm.lead', [['x_studio_lead_id', '=', $fbLeadId]], ['id']);
            
            if (!empty($leads)) {
                $leadId = $leads[0]['id'];
                $this->updateLead($leadId, $data, $contactId, $campaignId, $sourceId, $mediumId);
                return ['action' => 'updated_by_lead_id', 'lead_id' => $leadId];
            }
        }

        if ($formulario && $campaignName && $contactId) {
            $allLeads = $this->odoo->search('crm.lead', [
                ['partner_id', '=', $contactId],
                ['type', '=', 'opportunity']
            ], ['id', 'x_studio_formulario', 'name']);

            foreach ($allLeads as $existingLead) {
                $existingFormulario = $this->normalize($existingLead['x_studio_formulario'] ?? '');
                $existingCampaign = $this->normalize($existingLead['name'] ?? '');
                $normalizedFormulario = $this->normalize($formulario);
                $normalizedCampaign = $this->normalize($campaignName);

                // Comparación flexible: usar similar_text para tolerar pequeñas diferencias
                $formSimilarity = 0;
                $campSimilarity = 0;
                similar_text($existingFormulario, $normalizedFormulario, $formSimilarity);
                similar_text($existingCampaign, $normalizedCampaign, $campSimilarity);

                // Match si son exactamente iguales O si tienen más de 95% de similitud
                $formMatch = ($existingFormulario === $normalizedFormulario) || ($formSimilarity >= 95);
                $campMatch = ($existingCampaign === $normalizedCampaign) || ($campSimilarity >= 95);

                if ($formMatch && $campMatch) {
                    $leadId = $existingLead['id'];
                    
                    if ($fbLeadId) {
                        $this->odoo->write('crm.lead', $leadId, ['x_studio_lead_id' => $fbLeadId]);
                    }
                    
                    $this->updateLead($leadId, $data, $contactId, $campaignId, $sourceId, $mediumId);
                    return ['action' => 'matched_triplet', 'lead_id' => $leadId];
                }
            }
        }

        $leadId = $this->createLead($data, $contactId, $campaignId, $sourceId, $mediumId);
        return ['action' => 'created', 'lead_id' => $leadId];
    }

    private function createLead($data, $contactId, $campaignId, $sourceId, $mediumId)
    {
        $leadData = [
            'type' => 'opportunity',
            'partner_id' => $contactId,
            'name' => $data['utm_campaign'] ?? 'Unknown Campaign',
            'email_from' => $data['email'] ?? null,
            'phone' => $data['phone'] ?? null
        ];

        if ($campaignId) {
            $leadData['campaign_id'] = $campaignId;
        }
        if ($sourceId) {
            $leadData['source_id'] = $sourceId;
        }
        if ($mediumId) {
            $leadData['medium_id'] = $mediumId;
        }

        if (isset($data['utm_campaign'])) {
            $leadData['x_studio_campaing'] = $data['utm_campaign'];
        }
        if (isset($data['medium'])) {
            $leadData['x_studio_medium'] = $data['medium'];
        }
        if (isset($data['formulario'])) {
            $leadData['x_studio_formulario'] = $data['formulario'];
        }
        if (isset($data['ads_campaign'])) {
            $leadData['x_studio_nombre_del_ads'] = $data['ads_campaign'];
        }
        if (isset($data['proyecto'])) {
            $leadData['x_studio_selection_field_5n9_1j70a113o'] = $data['proyecto'];
        }
        if (isset($data['pases_full_day'])) {
            $leadData['x_studio_pases_full_day'] = $data['pases_full_day'];
        }
        if (isset($data['facebook_lead_id']) || isset($data['reference'])) {
            $leadData['x_studio_lead_id'] = $data['facebook_lead_id'] ?? $data['reference'];
        }
        if (isset($data['meta_info'])) {
            $leadData['x_studio_informacion_revelevante'] = $this->formatMetaInfoToHtml($data['meta_info']);
        }

        return $this->odoo->create('crm.lead', $leadData);
    }

    private function updateLead($leadId, $data, $contactId, $campaignId, $sourceId, $mediumId)
    {
        $updateData = [
            'partner_id' => $contactId
        ];

        if (isset($data['email'])) {
            $updateData['email_from'] = $data['email'];
        }
        if (isset($data['phone'])) {
            $updateData['phone'] = $data['phone'];
        }
        if ($campaignId) {
            $updateData['campaign_id'] = $campaignId;
        }
        if ($sourceId) {
            $updateData['source_id'] = $sourceId;
        }
        if ($mediumId) {
            $updateData['medium_id'] = $mediumId;
        }

        if (isset($data['utm_campaign'])) {
            $updateData['x_studio_campaing'] = $data['utm_campaign'];
        }
        if (isset($data['medium'])) {
            $updateData['x_studio_medium'] = $data['medium'];
        }
        if (isset($data['formulario'])) {
            $updateData['x_studio_formulario'] = $data['formulario'];
        }
        if (isset($data['ads_campaign'])) {
            $updateData['x_studio_nombre_del_ads'] = $data['ads_campaign'];
        }
        if (isset($data['proyecto'])) {
            $updateData['x_studio_selection_field_5n9_1j70a113o'] = $data['proyecto'];
        }
        if (isset($data['pases_full_day'])) {
            $updateData['x_studio_pases_full_day'] = $data['pases_full_day'];
        }
        if (isset($data['meta_info'])) {
            $updateData['x_studio_informacion_revelevante'] = $this->formatMetaInfoToHtml($data['meta_info']);
        }

        $this->odoo->write('crm.lead', $leadId, $updateData);
    }
}
