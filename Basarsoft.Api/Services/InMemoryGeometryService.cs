/*using System;
using System.Collections.Generic;
using System.Linq;
using System.Collections.Concurrent;
using System.Threading;
using Basarsoft.Api.Entity;
using Basarsoft.Api.Interfaces;
using NetTopologySuite.Geometries;
using NetTopologySuite.IO;

using AppGeometryType = Basarsoft.Api.Entity.GeometryType;
using EntityGeometry = Basarsoft.Api.Entity.Geometry;

namespace Basarsoft.Api.Services
{
    public class InMemoryGeometryService : IGeometryService
    {
        private static readonly ConcurrentDictionary<int, EntityGeometry> _store = new();
        private static int _nextId = 0;

        private static readonly WKTReader _wktReader = new(new GeometryFactory());

    /*public InMemoryGeometryService()
    {
        _store.TryAdd(1, new EntityGeometry { Id = 1, Name = "Test A", Type = AppGeometryType.Point });
        _store.TryAdd(2, new EntityGeometry { Id = 2, Name = "Test B", Type = AppGeometryType.LineString });
    }deneme için 

        public IEnumerable<EntityGeometry> GetAll(AppGeometryType? type = null)
        {
            var all = _store.Values.OrderBy(x => x.Id);
            return type is null ? all : all.Where(x => x.Type == type.Value);
        }

        public EntityGeometry? GetById(int id) => _store.TryGetValue(id, out var g) ? g : null;

        public EntityGeometry Add(CreateGeometryDto dto)
        {
            ValidateDto(dto);

            var type = DetectType(dto.WKT);

            if (type == AppGeometryType.Point)
            {
                var point = _wktReader.Read(dto.WKT) as NetTopologySuite.Geometries.Point;
                if (point != null)
                {
                    foreach (var g in _store.Values)
                    {
                        if (g.Type != AppGeometryType.Point) continue;
                        var eg = _wktReader.Read(g.WKT) as NetTopologySuite.Geometries.Point;
                        if (eg != null && eg.X == point.X && eg.Y == point.Y)
                            throw new ArgumentException("This point already exists.");
                    }
                }
            }

            var id = Interlocked.Increment(ref _nextId);

            var entity = new EntityGeometry
            {
                Id = id,
                Name = dto.Name,
                WKT  = dto.WKT,
                Type = type
            };

            _store.TryAdd(entity.Id, entity);
            return entity;
        }

        public IReadOnlyList<EntityGeometry> AddRange(IReadOnlyList<CreateGeometryDto> dtos)
        {
            if (dtos is null || dtos.Count == 0)
                throw new ArgumentException("At least one item is required.");

            foreach (var d in dtos)
                ValidateDto(d);

            var types = new AppGeometryType[dtos.Count];
            for (int i = 0; i < dtos.Count; i++)
                types[i] = DetectType(dtos[i].WKT);



            var batchPointKeys = new HashSet<string>(); // key: "X|Y" (round-trip format)

            var storePointKeys = new HashSet<string>();
            foreach (var g in _store.Values)
            {
                if (g.Type != AppGeometryType.Point) continue;
                var eg = _wktReader.Read(g.WKT) as NetTopologySuite.Geometries.Point;
                if (eg != null) storePointKeys.Add($"{eg.X:R}|{eg.Y:R}");
            }

            for (int i = 0; i < dtos.Count; i++)
            {
                if (types[i] != AppGeometryType.Point) continue;

                var p = _wktReader.Read(dtos[i].WKT) as NetTopologySuite.Geometries.Point;
                if (p == null) continue;

                var key = $"{p.X:R}|{p.Y:R}";

                if (!batchPointKeys.Add(key))
                    throw new ArgumentException("Request contains duplicate point(s).");

                if (storePointKeys.Contains(key))
                    throw new ArgumentException("This point already exists.");
            }

            int count  = dtos.Count;
            int lastId = System.Threading.Interlocked.Add(ref _nextId, count);
            int first  = lastId - count + 1;

            var created = new List<EntityGeometry>(count);
            for (int i = 0; i < count; i++)
            {
                var entity = new EntityGeometry
                {
                    Id   = first + i,
                    Name = dtos[i].Name,
                    WKT  = dtos[i].WKT,
                    Type = types[i]
                };
                _store.TryAdd(entity.Id, entity);
                created.Add(entity);
            }

            return created;
        }

        public EntityGeometry? Update(int id, UpdateGeometryDto dto)
        {
            ValidateDto(dto);

            var type = DetectType(dto.WKT);

            if (!_store.TryGetValue(id, out var existing))
            {
                return null;
            }

            if (type == AppGeometryType.Point)
            {
                var point = _wktReader.Read(dto.WKT) as NetTopologySuite.Geometries.Point;
                if (point != null)
                {
                    foreach (var g in _store.Values)
                    {
                        if (g.Id == id) continue;
                        if (g.Type != AppGeometryType.Point) continue;
                        var eg = _wktReader.Read(g.WKT) as NetTopologySuite.Geometries.Point;
                        if (eg != null && eg.X == point.X && eg.Y == point.Y)
                            throw new ArgumentException("This point already exists.");
                    }
                }
            }

            existing.Name = dto.Name;
            existing.WKT  = dto.WKT;
            existing.Type = type;

            _store[id] = existing;
            return existing;
        }

        public bool Delete(int id) => _store.TryRemove(id, out _);

        private static void ValidateDto(CreateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentNullException(nameof(dto));
            if (string.IsNullOrWhiteSpace(dto.Name))
                throw new ArgumentException("Name is required.", nameof(dto.Name));
            if (dto.Name.Length > 50)
                throw new ArgumentException("Name cannot be longer than 50 characters.", nameof(dto.Name));
            if (string.IsNullOrWhiteSpace(dto.WKT))
                throw new ArgumentException("WKT is required.", nameof(dto.WKT));
        }

        private static void ValidateDto(UpdateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentNullException(nameof(dto));
            if (string.IsNullOrWhiteSpace(dto.Name))
                throw new ArgumentException("Name is required.", nameof(dto.Name));
            if (dto.Name.Length > 50)
                throw new ArgumentException("Name cannot be longer than 50 characters.", nameof(dto.Name));
            if (string.IsNullOrWhiteSpace(dto.WKT))
                throw new ArgumentException("WKT is required.", nameof(dto.WKT));
        }

        private static AppGeometryType DetectType(string wkt)
        {
            try
            {
                var g = _wktReader.Read(wkt);
                return g switch
                {
                    Point      => AppGeometryType.Point,
                    LineString => AppGeometryType.LineString,
                    Polygon    => AppGeometryType.Polygon,
                    _          => throw new ArgumentException("Only POINT, LINESTRING, POLYGON are supported.")
                };
            }
            catch (Exception ex)
            {
                throw new ArgumentException($"Invalid WKT: {ex.Message}", nameof(wkt));
            }
        }
    }
}*/