<?php
declare(strict_types=1);
require_once dirname(__DIR__, 2) . '/templates/player/offline-player-template.php';
$slug = 'adding-items-into-area';
$effect = ['enabled' => true, 'engine' => $slug, 'config' => ['count' => 96, 'imgSrc2' => 'img/item.png']];
$flow = ['schemaVersion' => 2, 'title' => 'Adding items', 'slides' => [[
    'background' => ['src' => 'img/bg.png', 'effect' => $effect],
    'foregroundLayers' => [['src' => 'img/item.png', 'effect' => $effect]], 'audioLayers' => []
]]];
$html = buildOfflinePlayerHtml(json_encode($flow), '', [$slug => file_get_contents(dirname(__DIR__, 2) . '/effects/' . $slug . '-engine.js')]);
if (substr_count($html, 'inlineEngines["adding-items-into-area"]') !== 1 || str_contains($html, 'export function mount') || !str_contains($html, 'function createEffectImage')) {
    throw new RuntimeException('Portable effect integration failed');
}
echo "ADDING_ITEMS_PHP_OK\n";
