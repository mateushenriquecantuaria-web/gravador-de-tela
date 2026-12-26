# Desenha o ícone: monitor com o botão vermelho de gravar.
from PIL import Image, ImageDraw
S=1024
def r(d,b,raio,c): d.rounded_rectangle(b,raio,fill=c)
im=Image.new('RGBA',(S,S)); d=ImageDraw.Draw(im)
r(d,(40,110,984,760),90,'#f1f3f5'); r(d,(110,180,914,690),40,'#1d2736')
d.polygon([(420,750),(604,750),(650,890),(374,890)],fill='#ced4da'); r(d,(290,870,734,940),35,'#f1f3f5')
d.ellipse((337,260,687,610),fill='#ffffff'); d.ellipse((372,295,652,575),fill='#e5383b')
im.resize((256,256),Image.LANCZOS).save('app/icone.png')
im.resize((256,256),Image.LANCZOS).save('icone.ico',sizes=[(n,n) for n in (16,20,24,32,40,48,64,128,256)])
b=Image.new('RGBA',(256,256)); d=ImageDraw.Draw(b); d.ellipse((8,8,248,248),fill='#fff'); d.ellipse((36,36,220,220),fill='#e5383b'); b.resize((32,32),Image.LANCZOS).save('app/gravando.png')
