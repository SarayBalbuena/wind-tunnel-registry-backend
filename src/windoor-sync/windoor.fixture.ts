/** Synthetic page with the same markup as the tunnel's daily page (names are made up). */
const panel = (
  timestamp: number,
  time: string,
  title: string,
  rows: string,
) => `
<div class="row panel panel-default" style="margin-bottom:10px;" data-timestamp="${timestamp}">
  <div class="panel-heading text-center">
    <span class="pull-left"><strong>${time} </strong></span>
    <span class="text-center"><img src="https://example.test/twister_red.png" height="20px">${title}</span>
    <span class="pull-right"><strong>-1.5'</strong></span>
  </div>
  <div class="panel-body daily_panel_body"><div class="col-md-8"><table>${rows}</table></div></div>
</div>`;

const group = (label: string, flyers: [string, string][]) => `
<tr>
  <td><strong><span class="proflyer">${label}</span></strong></td>
  <td>${flyers
    .map(
      ([name, minutes]) =>
        `<div style="display : inline-block;">C</div> <strong><span class="proflyer">${name}</span></strong> (${minutes})<br>`,
    )
    .join('\n')}</td>
</tr>`;

// Thursday 2026-10-29, Europe/Madrid (CET): 18:30 = 17:30Z, 20:30 = 19:30Z
export const DAILY_PAGE = `<html><body>
${panel(1793295000, '18:30', 'PRO - Precio normal - SOUTH', group("1 PRO (30')", [['Saray', "30'"]]))}
${panel(
  1793296800,
  '19:00',
  'Reserved - Precio normal - SOUTH',
  group("4 FUN (12')", [
    ['Ana Lopez', "3' - wind3 doble"],
    ['Saray Perez', "3'"],
  ]),
)}
${panel(
  1793302200,
  '20:30',
  'Reserved - SOUTH &amp; Co',
  group("3 PRO (65')", [
    ['Arthur', "30'"],
    ['Dario', "30'"],
    ['Saray', "5'"],
  ]),
)}
</body><script>$(function(){ var x = "(5')"; });</script></html>`;

export const EMPTY_PAGE = '<html><body><div id="main"></div></body></html>';
