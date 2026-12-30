export const canvasEndpoints = {
  "brat": {
    "path": "/brat",
    "method": "GET",
    "title": "Brat Generator",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "query"
      }
    ]
  },
  "calliphone": {
    "path": "/canvas-calliphone",
    "method": "POST",
    "title": "Llamada de iPhone",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "duration",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "catatan": {
    "path": "/canvas-catatan",
    "method": "POST",
    "title": "Notas",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "chatml": {
    "path": "/canvas-chatml",
    "method": "POST",
    "title": "Chat de Mobile Legends",
    "video": false,
    "params": [
      {
        "name": "tag",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "message",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "message2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "message3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "message4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "detaildana": {
    "path": "/canvas-detaildana",
    "method": "POST",
    "title": "DANA · Muestra",
    "video": false,
    "params": [
      {
        "name": "date",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "accountId",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "amount",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "phone",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "fakecalldc2": {
    "path": "/canvas-fakecalldc2",
    "method": "POST",
    "title": "Videollamada de Discord",
    "video": false,
    "params": [
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image2",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "fakedonate": {
    "path": "/canvas-fakedonate",
    "method": "POST",
    "title": "Donación · Muestra",
    "video": false,
    "params": [
      {
        "name": "amount",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "message",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "fakefb": {
    "path": "/canvas-fakefb",
    "method": "POST",
    "title": "Publicación de Facebook",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "time",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "caption",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "reactions",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "shares",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image2",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "fakegrupip": {
    "path": "/canvas-fakegrupip",
    "method": "POST",
    "title": "Grupo de WhatsApp · iPhone",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "members",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "fakeseabank": {
    "path": "/canvas-fakeseabank",
    "method": "POST",
    "title": "SeaBank · Muestra",
    "video": false,
    "params": [
      {
        "name": "amount",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "globalml": {
    "path": "/canvas-globalml",
    "method": "POST",
    "title": "Ranking de Mobile Legends",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "rank",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "points",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "matches",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "points2",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "matches2",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "goodbye": {
    "path": "/canvas-goodbye",
    "method": "POST",
    "title": "Tarjeta de Despedida",
    "video": false,
    "params": [
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "guild",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "avatar",
        "type": "File",
        "required": false,
        "location": "formData"
      },
      {
        "name": "bg",
        "type": "File",
        "required": false,
        "location": "formData"
      },
      {
        "name": "members",
        "type": "Number",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "grupwaandro": {
    "path": "/canvas-grupwaandro",
    "method": "POST",
    "title": "Grupo de WhatsApp · Android",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "members",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "pencil",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "historyml": {
    "path": "/canvas-historyml",
    "method": "POST",
    "title": "Historial de Mobile Legends",
    "video": false,
    "params": [
      {
        "name": "stars",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "kills",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "deaths",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "assists",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "idelyric": {
    "path": "/canvas-idelyric",
    "method": "POST",
    "title": "IDE Lyric",
    "video": true,
    "params": [
      {
        "name": "line1",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "line2",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line3",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line4",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line5",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line6",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line7",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line8",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line9",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line10",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line11",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line12",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "idelyric2": {
    "path": "/canvas-idelyric2",
    "method": "POST",
    "title": "IDE Lyric 2",
    "video": true,
    "params": [
      {
        "name": "line1",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "line2",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line3",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line4",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line5",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line6",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line7",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line8",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line9",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line10",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line11",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line12",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "idelyric3": {
    "path": "/canvas-idelyric3",
    "method": "POST",
    "title": "IDE Lyric 3",
    "video": true,
    "params": [
      {
        "name": "line1",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "line2",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line3",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line4",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line5",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line6",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line7",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line8",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line9",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line10",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line11",
        "type": "String",
        "required": false,
        "location": "body"
      },
      {
        "name": "line12",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "igreply": {
    "path": "/canvas-igreply",
    "method": "POST",
    "title": "Respuesta de Instagram",
    "video": false,
    "params": [
      {
        "name": "caption",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "reactions",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "time",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "label",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "introvid": {
    "path": "/canvas-introvid",
    "method": "POST",
    "title": "Intro animada",
    "video": true,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "theme",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "iqc4": {
    "path": "/canvas-iqc4",
    "method": "POST",
    "title": "Chat de iPhone 4",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "iqc5": {
    "path": "/canvas-iqc5",
    "method": "POST",
    "title": "Chat de iPhone 5",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "iqcgrup": {
    "path": "/canvas-iqcgrup",
    "method": "POST",
    "title": "Chat grupal",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "message",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "time",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "memetesla": {
    "path": "/canvas-memetesla",
    "method": "POST",
    "title": "Meme de Tesla",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "mograph": {
    "path": "/canvas-mograph",
    "method": "POST",
    "title": "Motion graphics",
    "video": true,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image2",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "nulis2": {
    "path": "/canvas-nulis2",
    "method": "POST",
    "title": "Texto manuscrito",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "nulissurat": {
    "path": "/canvas-nulissurat",
    "method": "POST",
    "title": "Carta manuscrita",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "poster": {
    "path": "/canvas-poster",
    "method": "POST",
    "title": "Póster",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "title",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "description",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "posterfilm": {
    "path": "/canvas-posterfilm",
    "method": "POST",
    "title": "Póster de película",
    "video": false,
    "params": [
      {
        "name": "title",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "year",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "genre",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "director",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "producer",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "cast",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "posterlagu": {
    "path": "/canvas-posterlagu",
    "method": "POST",
    "title": "Póster de canción",
    "video": false,
    "params": [
      {
        "name": "artist",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "title",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "postermusic": {
    "path": "/canvas-postermusic",
    "method": "POST",
    "title": "Póster musical",
    "video": false,
    "params": [
      {
        "name": "song1",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "song2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "postermusic2": {
    "path": "/canvas-postermusic2",
    "method": "POST",
    "title": "Póster musical 2",
    "video": false,
    "params": [
      {
        "name": "song1",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "song2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "postermusic3": {
    "path": "/canvas-postermusic3",
    "method": "POST",
    "title": "Póster musical 3",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "song",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "postermusic4": {
    "path": "/canvas-postermusic4",
    "method": "POST",
    "title": "Póster musical 4",
    "video": false,
    "params": [
      {
        "name": "song1",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "song2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "postermusicvid": {
    "path": "/canvas-postermusicvid",
    "method": "POST",
    "title": "Póster musical animado",
    "video": true,
    "params": [
      {
        "name": "song1",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "song2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "profileff2": {
    "path": "/canvas-profileff2",
    "method": "POST",
    "title": "Perfil de Free Fire",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "region",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "level",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "likes",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "userId",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "profileig2": {
    "path": "/canvas-profileig2",
    "method": "POST",
    "title": "Perfil de Instagram",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "posts",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "followers",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "following",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "song",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "profiletiktok": {
    "path": "/canvas-profiletiktok",
    "method": "POST",
    "title": "Perfil de TikTok",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "following",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "followers",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "likes",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "note",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "badge",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "profiletiktok2": {
    "path": "/canvas-profiletiktok2",
    "method": "POST",
    "title": "Perfil de TikTok 2",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "following",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "followers",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "likes",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "quote": {
    "path": "/canvas-quote",
    "method": "POST",
    "title": "Cita",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "quote-duo": {
    "path": "/canvas-quote-duo",
    "method": "POST",
    "title": "Cita a dos tonos",
    "video": false,
    "params": [
      {
        "name": "top",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "bottom",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "author",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "quote2": {
    "path": "/canvas-quote2",
    "method": "POST",
    "title": "Cita con fondo",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "quote4": {
    "path": "/canvas-quote4",
    "method": "POST",
    "title": "Cita en papel",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "quote6": {
    "path": "/canvas-quote6",
    "method": "POST",
    "title": "Cita manuscrita",
    "video": false,
    "params": [
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  },
  "quote7": {
    "path": "/canvas-quote7",
    "method": "POST",
    "title": "Cita editorial",
    "video": false,
    "params": [
      {
        "name": "title",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "text",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "number",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "quotechat": {
    "path": "/canvas-quotechat",
    "method": "POST",
    "title": "Cita con retrato",
    "video": false,
    "params": [
      {
        "name": "title",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "message",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "author",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "ship": {
    "path": "/canvas-ship",
    "method": "POST",
    "title": "Ship / Compatibilidad",
    "video": false,
    "params": [
      {
        "name": "avatar1",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "avatar2",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "percent",
        "type": "Number",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "starboy": {
    "path": "/canvas-starboy",
    "method": "POST",
    "title": "Starboy",
    "video": false,
    "params": [
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      }
    ]
  },
  "telegramprofile": {
    "path": "/canvas-telegramprofile",
    "method": "POST",
    "title": "Perfil de Telegram",
    "video": false,
    "params": [
      {
        "name": "name",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "channel",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "birthday",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "bio",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image2",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "typography": {
    "path": "/canvas-typography",
    "method": "POST",
    "title": "Tipografía animada",
    "video": true,
    "params": [
      {
        "name": "line1",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "line2",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line3",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line4",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line5",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line6",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line7",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line8",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line9",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line10",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line11",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line12",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line13",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "line14",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "image",
        "type": "File",
        "required": true,
        "location": "formData"
      },
      {
        "name": "image2",
        "type": "File",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "videotron": {
    "path": "/canvas-videotron",
    "method": "POST",
    "title": "Pantalla urbana",
    "video": false,
    "params": [
      {
        "name": "message",
        "type": "String",
        "required": true,
        "location": "body"
      },
      {
        "name": "sender",
        "type": "String",
        "required": false,
        "location": "body"
      }
    ]
  },
  "welcome": {
    "path": "/canvas-welcome",
    "method": "POST",
    "title": "Tarjeta de Bienvenida",
    "video": false,
    "params": [
      {
        "name": "username",
        "type": "String",
        "required": true,
        "location": "formData"
      },
      {
        "name": "guild",
        "type": "String",
        "required": false,
        "location": "formData"
      },
      {
        "name": "avatar",
        "type": "File",
        "required": false,
        "location": "formData"
      },
      {
        "name": "bg",
        "type": "File",
        "required": false,
        "location": "formData"
      },
      {
        "name": "members",
        "type": "Number",
        "required": false,
        "location": "formData"
      }
    ]
  },
  "carbon": {
    "path": "/carbon",
    "method": "POST",
    "title": "Carbon",
    "video": false,
    "params": [
      {
        "name": "code",
        "type": "String",
        "required": true,
        "location": "body"
      }
    ]
  }
};
