import {dateKey,shiftDay,money} from './data.js';

function receiptImage(shop, amount, date, color, emoji) {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 720;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0,0,600,720);
  gradient.addColorStop(0,color);
  gradient.addColorStop(1,'#24192f');
  context.fillStyle = gradient;
  context.fillRect(0,0,600,720);
  context.save();
  context.translate(300,360);
  context.rotate(-.09);
  context.shadowColor = '#21102388';
  context.shadowBlur = 36;
  context.shadowOffsetY = 13;
  context.fillStyle = '#fbf5e8';
  context.fillRect(-210,-268,420,535);
  context.shadowColor = 'transparent';
  context.fillStyle = '#272135';
  context.textAlign = 'center';
  context.font = '60px sans-serif';
  context.fillText(emoji,0,-148);
  context.font = 'bold 35px sans-serif';
  context.fillText(shop,0,-76,370);
  context.font = '22px sans-serif';
  context.fillText('BIÊN LAI MẪU',0,-25);
  context.fillText(date.split('-').reverse().join('/'),0,20);
  context.strokeStyle = '#8a8393';
  context.setLineDash([5,5]);
  context.beginPath();
  context.moveTo(-175,60);
  context.lineTo(175,60);
  context.stroke();
  context.font = '22px sans-serif';
  context.fillText('TỔNG CỘNG',0,115);
  context.font = 'bold 43px sans-serif';
  context.fillText(money(amount),0,171);
  context.font = '20px sans-serif';
  context.fillText('Cảm ơn quý khách!',0,222);
  context.restore();
  return canvas.toDataURL('image/jpeg',.85);
}

export function addDemo(state) {
  if (state.settings.demoInserted) return;
  const template = [
    ['food','Bún bò',65000,0,'cash','#ad5575','🍜'],
    ['coffee','Cà phê sữa',42000,0,'bank','#8e694b','☕'],
    ['travel','Đổ xăng',70000,1,'cash'],
    ['shop','Đi siêu thị',365000,2,'bank','#8a75bf','🛍️'],
    ['bill','Tiền điện',420000,3,'bank','#578687','💡'],
    ['food','Ăn tối',190000,5,'cash','#ad6963','🍲'],
    ['salary','Lương tháng',12500000,8,'bank'],
    ['home','Đồ gia dụng',289000,11,'bank']
  ];
  const now = dateKey();
  template.forEach(([categoryId,note,amount,offset,walletId,color,emoji],index) => {
    if (!state.categories.some(item=>item.id === categoryId) || !state.wallets.some(item=>item.id === walletId)) return;
    const date = shiftDay(now,-offset);
    state.entries.push({id:'demo-'+index,type:categoryId === 'salary' ? 'income' : 'expense',
      amount,categoryId,note,walletId,date,time:'12:30',demo:true,created:Date.now()-index,
      image:color ? receiptImage(note,amount,date,color,emoji) : ''});
  });
  state.settings.demoInserted=true;
}
