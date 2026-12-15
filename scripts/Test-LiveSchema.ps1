[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri] $EnvironmentUrl,
    [Parameter(Mandatory)][guid] $ProjectId,
    [Parameter(Mandatory)][guid] $ExpectedOrganizationId
)
$ErrorActionPreference = 'Stop'
if (-not $EnvironmentUrl.IsAbsoluteUri -or $EnvironmentUrl.Scheme -ne 'https' -or
    $EnvironmentUrl.UserInfo -or $EnvironmentUrl.AbsolutePath -ne '/' -or $EnvironmentUrl.Query -or $EnvironmentUrl.Fragment) {
    throw 'EnvironmentUrl must be an HTTPS origin without credentials, path, query, or fragment.'
}
$EnvironmentUrl = $EnvironmentUrl.GetLeftPart([UriPartial]::Authority)
$tokenResponse = & az account get-access-token --resource $EnvironmentUrl --output json
if ($LASTEXITCODE -ne 0) { throw 'Target token acquisition failed. Complete authentication yourself; this script does not change accounts.' }
$headers = @{
    Authorization = 'Bearer ' + ($tokenResponse | ConvertFrom-Json).accessToken
    Prefer = 'odata.maxpagesize=500'
}
$api = "$EnvironmentUrl/api/data/v9.2"
$who = Invoke-RestMethod -Uri "$api/WhoAmI" -Headers $headers
if ([guid]$who.OrganizationId -ne $ExpectedOrganizationId) { throw 'Unexpected organization identity.' }
function Read-Rows([string] $Path) {
    $next = "$api/$Path"
    $seen = [Collections.Generic.HashSet[string]]::new()
    while ($next) {
        if (-not $next.StartsWith("$api/", [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected pagination origin.' }
        if (-not $seen.Add($next)) { throw 'Repeated pagination link.' }
        $page = Invoke-RestMethod -Uri $next -Headers $headers
        $page.value
        $next = $page.'@odata.nextLink'
    }
}
$project = Invoke-RestMethod -Uri "$api/msdyn_projects($ProjectId)`?`$select=msdyn_projectid,msdyn_subject" -Headers $headers
$tasks = @(Read-Rows ("msdyn_projecttasks?`$select=msdyn_projecttaskid,msdyn_subject,msdyn_descriptionplaintext,_msdyn_project_value,_msdyn_parenttask_value,msdyn_displaysequence,msdyn_outlinelevel,msdyn_summary,msdyn_scheduledstart,msdyn_scheduledend,msdyn_start,msdyn_finish,msdyn_duration,msdyn_effort,msdyn_progress&`$filter=_msdyn_project_value eq $ProjectId&`$orderby=msdyn_displaysequence,msdyn_projecttaskid"))
$assignments = @(Read-Rows ("msdyn_resourceassignments?`$select=msdyn_resourceassignmentid,_msdyn_projectid_value,_msdyn_taskid_value,_msdyn_projectteamid_value,_msdyn_bookableresourceid_value,msdyn_name&`$filter=_msdyn_projectid_value eq $ProjectId"))
$teams = @(Read-Rows ("msdyn_projectteams?`$select=msdyn_projectteamid,_msdyn_project_value,_msdyn_bookableresourceid_value,msdyn_name&`$filter=_msdyn_project_value eq $ProjectId"))
$dependencies = @(Read-Rows ("msdyn_projecttaskdependencies?`$select=msdyn_projecttaskdependencyid,_msdyn_project_value,_msdyn_predecessortask_value,_msdyn_successortask_value,msdyn_linktype,msdyn_projecttaskdependencylinklaginseconds&`$filter=_msdyn_project_value eq $ProjectId"))
$progressMetadata = @(Read-Rows "EntityDefinitions(LogicalName='msdyn_projecttask')/Attributes/Microsoft.Dynamics.CRM.DecimalAttributeMetadata?`$select=LogicalName,MinValue,MaxValue&`$filter=LogicalName eq 'msdyn_progress'")
if ($progressMetadata.Count -ne 1 -or $progressMetadata[0].MaxValue -ne 100) { throw 'Unexpected progress metadata.' }
$dateMetadata = @(Read-Rows "EntityDefinitions(LogicalName='msdyn_projecttask')/Attributes/Microsoft.Dynamics.CRM.DateTimeAttributeMetadata?`$select=LogicalName,DateTimeBehavior,Format&`$filter=LogicalName eq 'msdyn_scheduledstart' or LogicalName eq 'msdyn_scheduledend'")
$ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($task in $tasks) {
    if (-not $ids.Add($task.msdyn_projecttaskid)) { throw 'Duplicate task in paginated result.' }
    if ([guid]$task._msdyn_project_value -ne $ProjectId) { throw 'Task outside selected project.' }
}
$orphans = @($tasks | Where-Object { $_._msdyn_parenttask_value -and -not $ids.Contains($_._msdyn_parenttask_value) })
$resourceIds = @($assignments._msdyn_bookableresourceid_value + $teams._msdyn_bookableresourceid_value | Where-Object { $_ } | Sort-Object -Unique)
foreach ($resourceId in $resourceIds) {
    $null = Invoke-RestMethod -Uri "$api/bookableresources($resourceId)`?`$select=bookableresourceid,name" -Headers $headers
}
[ordered]@{
    observedAtUtc = [DateTime]::UtcNow.ToString('o')
    tasks = $tasks.Count
    summaryTasks = @($tasks | Where-Object msdyn_summary).Count
    missingParents = $orphans.Count
    assignments = $assignments.Count
    assignmentsWithoutResourceOrTeam = @($assignments | Where-Object { -not $_._msdyn_bookableresourceid_value -and -not $_._msdyn_projectteamid_value }).Count
    teams = $teams.Count
    dependencies = $dependencies.Count
    referencedResourcesReadable = $resourceIds.Count
    progressMinimum = $progressMetadata[0].MinValue
    progressMaximum = $progressMetadata[0].MaxValue
    dateMetadata = @($dateMetadata | Select-Object LogicalName, Format, DateTimeBehavior)
    scope = 'Read-only Web API verification as current Azure CLI identity; not a PCF runtime or Team Member test.'
} | ConvertTo-Json -Depth 6
